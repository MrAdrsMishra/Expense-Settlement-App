import request from 'supertest';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb } from './setup.js';
import { registerUser } from './helpers.js';
import { ExpensePayment } from '../src/models/ExpensePayment.js';
import { computeGroupFinancialState } from '../src/services/balanceService.js';

let app;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
});

beforeEach(async () => {
  await clearTestDb();
});

afterAll(async () => {
  await stopTestDb();
});

async function setupExpenseScenario() {
  const alex = await registerUser(app, { username: 'alex' });
  const rahul = await registerUser(app, { username: 'rahul' });
  const sam = await registerUser(app, { username: 'sam' });
  const nonParticipant = await registerUser(app, { username: 'priya' });

  const gRes = await request(app)
    .post('/api/v1/groups')
    .set('Authorization', `Bearer ${alex.token}`)
    .send({
      name: 'Weekend Trip',
      memberUsernames: ['rahul', 'sam', 'priya'],
    });
  const groupId = gRes.body.data.group.id;

  const expRes = await request(app)
    .post(`/api/v1/groups/${groupId}/expenses`)
    .set('Authorization', `Bearer ${alex.token}`)
    .send({
      title: 'Dinner',
      items: [
        {
          name: 'Pizza',
          quantity: 1,
          unitPrice: 60000,
          splitType: 'equal',
          participants: [
            { userId: alex.user.id },
            { userId: rahul.user.id },
            { userId: sam.user.id },
          ],
        },
      ],
    });

  return {
    groupId,
    expenseId: expRes.body.data.expense.id,
    itemId: expRes.body.data.items[0].id,
    alex,
    rahul,
    sam,
    nonParticipant,
  };
}

describe('Payments and At-Least-One Approval Workflow', () => {
  it('starts pending without auto-approving payer, does not count pending funding, and verifies on first participant accept', async () => {
    const { groupId, expenseId, alex, rahul } = await setupExpenseScenario();

    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 60000,
      });

    expect(payRes.status).toBe(201);
    const paymentId = payRes.body.data.payment.id;
    expect(payRes.body.data.payment.status).toBe('pending_approval');
    expect(payRes.body.data.canDecide).toBe(false);
    // Only other participants (Rahul & Sam) are approvers; creator/payer Alex cannot approve own payment
    expect(payRes.body.data.approvalSummary).toEqual({
      total: 2,
      accepted: 0,
      pending: 2,
      declined: 0,
    });

    // Creator/payer Alex cannot accept or decline their own payment, and sees it in myWaitingPayments
    const selfApprove = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.error.code).toBe('CANNOT_APPROVE_OWN_PAYMENT');

    const alexFeed = await request(app)
      .get('/api/v1/payments/pending-approvals')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(alexFeed.body.data.pendingApprovals).toHaveLength(0);
    expect(alexFeed.body.data.myWaitingPayments).toHaveLength(1);
    expect(alexFeed.body.data.myWaitingPayments[0].canDecide).toBe(false);

    // Pending payment does NOT count as verified funding yet
    const midState = await computeGroupFinancialState(groupId);
    expect(midState.totals.totalVerifiedVendorFunding).toBe(0);
    expect(midState.totals.pendingPaymentsAmount).toBe(60000);

    // First other participant acceptance (e.g. Rahul) verifies the payment immediately
    const a1 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(a1.status).toBe(200);
    expect(a1.body.data.payment.status).toBe('verified');
    expect(a1.body.data.payment.verifiedAt).toBeTruthy();

    // Duplicate accept by Rahul is idempotent
    const a1Dup = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(a1Dup.status).toBe(200);
    expect(a1Dup.body.data.payment.status).toBe('verified');

    const finalState = await computeGroupFinancialState(groupId);
    expect(finalState.totals.totalVerifiedVendorFunding).toBe(60000);
  });

  it('marks payment declined on single decline, rejects nonparticipants, and ignores body userId spoofing', async () => {
    const { groupId, expenseId, alex, rahul, sam, nonParticipant } = await setupExpenseScenario();

    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 60000,
      });
    const paymentId = payRes.body.data.payment.id;

    // Nonparticipant Priya (even though she is a group member) cannot approve
    const nonPartRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${nonParticipant.token}`)
      .send({ decision: 'accept' });
    expect(nonPartRes.status).toBe(403);

    // Rahul declines (ignoring spoofed userId: sam) -> entire payment becomes declined and does not count as verified funding
    const declineRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'decline', userId: sam.user.id });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.payment.status).toBe('declined');
    expect(declineRes.body.data.payment.declinedBy.username).toBe('rahul');
    const samApproval = declineRes.body.data.approvals.find((a) => a.userId === sam.user.id);
    expect(samApproval.decision).toBe('pending');

    const state = await computeGroupFinancialState(groupId);
    expect(state.totals.totalVerifiedVendorFunding).toBe(0);
  });

  it('handles concurrent approvals safely without verifying twice', async () => {
    const { groupId, expenseId, alex, rahul, sam } = await setupExpenseScenario();

    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 60000,
      });
    const paymentId = payRes.body.data.payment.id;

    // Rahul and Sam approve concurrently from pending_approval
    const [resR, resS] = await Promise.all([
      request(app)
        .post(`/api/v1/payments/${paymentId}/decision`)
        .set('Authorization', `Bearer ${rahul.token}`)
        .send({ decision: 'accept' }),
      request(app)
        .post(`/api/v1/payments/${paymentId}/decision`)
        .set('Authorization', `Bearer ${sam.token}`)
        .send({ decision: 'accept' }),
    ]);

    expect([200, 409]).toContain(resR.status);
    expect([200, 409]).toContain(resS.status);
    expect(resR.status === 200 || resS.status === 200).toBe(true);

    const paymentDoc = await ExpensePayment.findById(paymentId);
    expect(paymentDoc.status).toBe('verified');

    const state = await computeGroupFinancialState(groupId);
    expect(state.totals.totalVerifiedVendorFunding).toBe(60000);
  });

  it('invalidates pending approval round and creates a fresh snapshot when material expense details change', async () => {
    const { expenseId, itemId, alex, rahul, sam, nonParticipant } = await setupExpenseScenario();

    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 50000,
      });
    const paymentId = payRes.body.data.payment.id;

    // Material edit while payment is pending: add Priya to the item participants and update price
    await request(app)
      .patch(`/api/v1/expenses/${expenseId}/items/${itemId}`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        unitPrice: 80000,
        participants: [
          { userId: alex.user.id },
          { userId: rahul.user.id },
          { userId: sam.user.id },
          { userId: nonParticipant.user.id },
        ],
      });

    // Approval version bumped to 2, all 3 other participants (Rahul, Sam, Priya) are pending
    const check = await request(app)
      .get(`/api/v1/payments/${paymentId}/approvals`)
      .set('Authorization', `Bearer ${alex.token}`);

    expect(check.status).toBe(200);
    expect(check.body.data.payment.approvalVersion).toBe(2);
    expect(check.body.data.payment.status).toBe('pending_approval');
    expect(check.body.data.approvalSummary).toEqual({
      total: 3,
      accepted: 0,
      pending: 3,
      declined: 0,
    });
  });

  it('prevents verified payments from exceeding expense total and supports auditable reversal', async () => {
    const { groupId, expenseId, alex, rahul, sam } = await setupExpenseScenario();

    const overPay = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 70000, // expense total is 60000
      });
    expect(overPay.status).toBe(422);

    const p1 = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 60000,
      });
    const paymentId = p1.body.data.payment.id;

    await Promise.all([
      request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${alex.token}`).send({ decision: 'accept' }),
      request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${rahul.token}`).send({ decision: 'accept' }),
      request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${sam.token}`).send({ decision: 'accept' }),
    ]);

    const revRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ reason: 'Wrong amount entered' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.payment.status).toBe('reversed');

    const state = await computeGroupFinancialState(groupId);
    expect(state.totals.totalVerifiedVendorFunding).toBe(0);
  });

  it('includes newly accepted payment in recentlyAccepted for every required member while clearing pendingApprovals', async () => {
    const { expenseId, alex, rahul, sam } = await setupExpenseScenario();

    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Pizza Place' },
        amount: 60000,
      });
    const paymentId = payRes.body.data.payment.id;

    // Rahul accepts -> verified
    const accRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(accRes.status).toBe(200);
    expect(accRes.body.data.payment.verifiedBy.username).toBe('rahul');

    // Every participant (alex, rahul, sam) sees 0 pendingApprovals and sees it in recentlyAccepted
    for (const member of [alex, rahul, sam]) {
      const feedRes = await request(app)
        .get('/api/v1/payments/pending-approvals')
        .set('Authorization', `Bearer ${member.token}`);
      expect(feedRes.status).toBe(200);
      expect(feedRes.body.data.pendingApprovals).toHaveLength(0);
      expect(feedRes.body.data.recentlyAccepted).toHaveLength(1);
      expect(feedRes.body.data.recentlyAccepted[0].payment.status).toBe('verified');
      expect(feedRes.body.data.recentlyAccepted[0].payment.verifiedBy.username).toBe('rahul');
    }
  });
});
