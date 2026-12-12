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

describe('Payments and Unanimous Approval Workflow', () => {
  it('starts pending without auto-approving payer, requires all participants, and does not count pending funding', async () => {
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

    expect(payRes.status).toBe(201);
    const paymentId = payRes.body.data.payment.id;
    expect(payRes.body.data.payment.status).toBe('pending_approval');
    expect(payRes.body.data.approvalSummary).toEqual({
      total: 3,
      accepted: 0,
      pending: 3,
      declined: 0,
    });

    // Pending payment does NOT count as verified funding yet
    const midState = await computeGroupFinancialState(groupId);
    expect(midState.totals.totalVerifiedVendorFunding).toBe(0);
    expect(midState.totals.pendingPaymentsAmount).toBe(60000);

    // Alex accepts -> still pending
    const a1 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });
    expect(a1.status).toBe(200);
    expect(a1.body.data.payment.status).toBe('pending_approval');

    // Duplicate accept by Alex is idempotent
    const a1Dup = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });
    expect(a1Dup.status).toBe(200);
    expect(a1Dup.body.data.approvalSummary.accepted).toBe(1);

    // Rahul accepts -> still pending
    const a2 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(a2.body.data.payment.status).toBe('pending_approval');

    // Sam accepts -> verified!
    const a3 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({ decision: 'accept' });
    expect(a3.status).toBe(200);
    expect(a3.body.data.payment.status).toBe('verified');
    expect(a3.body.data.payment.verifiedAt).toBeTruthy();

    const finalState = await computeGroupFinancialState(groupId);
    expect(finalState.totals.totalVerifiedVendorFunding).toBe(60000);
  });

  it('marks payment declined on single decline, rejects nonparticipants, and ignores body userId spoofing', async () => {
    const { groupId, expenseId, alex, rahul, nonParticipant } = await setupExpenseScenario();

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

    // Spoofed userId in body cannot approve for Rahul (token is Priya -> still 403; token is Alex -> only approves for Alex)
    const spoofRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept', userId: rahul.user.id });
    expect(spoofRes.body.data.approvalSummary.accepted).toBe(1);
    const rahulApproval = spoofRes.body.data.approvals.find((a) => a.userId === rahul.user.id);
    expect(rahulApproval.decision).toBe('pending');

    // Rahul declines -> entire payment becomes declined and does not count as verified funding
    const declineRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'decline' });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.payment.status).toBe('declined');

    const state = await computeGroupFinancialState(groupId);
    expect(state.totals.totalVerifiedVendorFunding).toBe(0);
  });

  it('handles concurrent final approvals safely without verifying twice', async () => {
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

    await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });

    // Rahul and Sam approve concurrently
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

    expect([200]).toContain(resR.status);
    expect([200]).toContain(resS.status);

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

    // Alex and Rahul accept v1
    await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });
    await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });

    // Material edit: add Priya to the item participants and update price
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

    // Approval version bumped to 2, all 4 participants are pending again
    const check = await request(app)
      .get(`/api/v1/payments/${paymentId}/approvals`)
      .set('Authorization', `Bearer ${alex.token}`);

    expect(check.status).toBe(200);
    expect(check.body.data.payment.approvalVersion).toBe(2);
    expect(check.body.data.payment.status).toBe('pending_approval');
    expect(check.body.data.approvalSummary).toEqual({
      total: 4,
      accepted: 0,
      pending: 4,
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
});
