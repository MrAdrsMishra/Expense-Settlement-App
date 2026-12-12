import request from 'supertest';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb } from './setup.js';
import { registerUser } from './helpers.js';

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

async function setupWithVerifiedExpense() {
  const alex = await registerUser(app, { username: 'alex' });
  const rahul = await registerUser(app, { username: 'rahul' });
  const sam = await registerUser(app, { username: 'sam' });

  const gRes = await request(app)
    .post('/api/v1/groups')
    .set('Authorization', `Bearer ${alex.token}`)
    .send({ name: 'Flatmates', memberUsernames: ['rahul', 'sam'] });
  const groupId = gRes.body.data.group.id;

  const expRes = await request(app)
    .post(`/api/v1/groups/${groupId}/expenses`)
    .set('Authorization', `Bearer ${alex.token}`)
    .send({
      title: 'Groceries',
      items: [
        {
          name: 'Essentials',
          quantity: 1,
          unitPrice: 90000, // ₹900 -> 30000 each
          splitType: 'equal',
          participants: [
            { userId: alex.user.id },
            { userId: rahul.user.id },
            { userId: sam.user.id },
          ],
        },
      ],
    });
  const expenseId = expRes.body.data.expense.id;

  const payRes = await request(app)
    .post(`/api/v1/expenses/${expenseId}/payments`)
    .set('Authorization', `Bearer ${alex.token}`)
    .send({
      payerType: 'user',
      paidBy: alex.user.id,
      paidTo: { type: 'vendor', vendorName: 'SuperMart' },
      amount: 90000,
    });
  const paymentId = payRes.body.data.payment.id;

  await Promise.all([
    request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${alex.token}`).send({ decision: 'accept' }),
    request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${rahul.token}`).send({ decision: 'accept' }),
    request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${sam.token}`).send({ decision: 'accept' }),
  ]);

  return { groupId, expenseId, alex, rahul, sam };
}

describe('Balances, Summaries, and Settlements', () => {
  it('supports partial and full settlements, prevents settled status while pending, and rejects over-settlement', async () => {
    const { groupId, alex, rahul, sam } = await setupWithVerifiedExpense();

    // Initial balances: Alex +60000, Rahul -30000, Sam -30000
    const bal1 = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(bal1.status).toBe(200);
    expect(bal1.body.data.status).toBe('active');
    expect(bal1.body.data.suggestedSettlements).toHaveLength(2);

    // Over-settlement rejected (Rahul owes 30000, tries to settle 35000)
    const overSettle = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        paidBy: { type: 'user', userId: rahul.user.id },
        paidTo: alex.user.id,
        amount: 35000,
      });
    expect(overSettle.status).toBe(422);
    expect(overSettle.body.error.code).toBe('OVER_SETTLEMENT');

    // Rahul makes a partial settlement of 10000 (₹100)
    const s1Create = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        paidBy: { type: 'user', userId: rahul.user.id },
        paidTo: alex.user.id,
        amount: 10000,
      });
    expect(s1Create.status).toBe(201);
    const s1Id = s1Create.body.data.settlement.id;
    expect(s1Create.body.data.settlement.status).toBe('pending');

    // Complete partial settlement
    const s1Comp = await request(app)
      .post(`/api/v1/settlements/${s1Id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(s1Comp.status).toBe(200);
    expect(s1Comp.body.data.settlement.status).toBe('completed');

    // Rahul remaining owed: -20000; Alex: +50000
    const bal2 = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${rahul.token}`);
    const rahulBal = bal2.body.data.balances.find((b) => b.userId === rahul.user.id);
    const alexBal = bal2.body.data.balances.find((b) => b.userId === alex.user.id);
    expect(rahulBal.netBalance).toBe(-20000);
    expect(alexBal.netBalance).toBe(50000);

    // Trying to settle remaining 25000 for Rahul is rejected
    const secondOver = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        paidBy: { type: 'user', userId: rahul.user.id },
        paidTo: alex.user.id,
        amount: 25000,
      });
    expect(secondOver.status).toBe(422);

    // Complete remaining settlements: Rahul 20000, Sam 30000
    const s2 = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ paidBy: { type: 'user', userId: rahul.user.id }, paidTo: alex.user.id, amount: 20000 });
    const s3 = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({ paidBy: { type: 'user', userId: sam.user.id }, paidTo: alex.user.id, amount: 30000 });

    await request(app)
      .post(`/api/v1/settlements/${s2.body.data.settlement.id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);

    // While s3 is still pending, group must remain active
    const midCheck = await request(app)
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(midCheck.body.data.group.status).toBe('active');

    await request(app)
      .post(`/api/v1/settlements/${s3.body.data.settlement.id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);

    // Now group is settled
    const settledCheck = await request(app)
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(settledCheck.body.data.group.status).toBe('settled');

    // Reversing s3 restores Sam's -30000 and Alex's +30000 and moves group back to active
    const revRes = await request(app)
      .post(`/api/v1/settlements/${s3.body.data.settlement.id}/reverse`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ reason: 'Bank transfer bounced' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.settlement.status).toBe('reversed');

    const afterRev = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(afterRev.body.data.status).toBe('active');
    expect(afterRev.body.data.balances.find((b) => b.userId === sam.user.id).netBalance).toBe(-30000);
  });

  it('does not count intermediary group_member payment as new vendor funding or clear liability twice', async () => {
    const { groupId, expenseId, alex, rahul, sam } = await setupWithVerifiedExpense();

    // Rahul reimburses Alex ₹300 directly via an expense payment (paidTo: group_member)
    const payRes = await request(app)
      .post(`/api/v1/expenses/${expenseId}/payments`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        payerType: 'user',
        paidBy: rahul.user.id,
        paidTo: { type: 'group_member', memberId: alex.user.id },
        amount: 30000,
      });
    expect(payRes.status).toBe(201);
    const pId = payRes.body.data.payment.id;

    await Promise.all([
      request(app).post(`/api/v1/payments/${pId}/decision`).set('Authorization', `Bearer ${alex.token}`).send({ decision: 'accept' }),
      request(app).post(`/api/v1/payments/${pId}/decision`).set('Authorization', `Bearer ${rahul.token}`).send({ decision: 'accept' }),
      request(app).post(`/api/v1/payments/${pId}/decision`).set('Authorization', `Bearer ${sam.token}`).send({ decision: 'accept' }),
    ]);

    const balRes = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alex.token}`);

    // Total vendor funding stays 90000 (not 120000!)
    expect(balRes.body.data.totals.totalVerifiedVendorFunding).toBe(90000);

    // Rahul is now 0, Alex is +30000 (still owed by Sam), Sam is -30000
    const map = new Map(balRes.body.data.balances.map((b) => [b.userId, b.netBalance]));
    expect(map.get(rahul.user.id)).toBe(0);
    expect(map.get(alex.user.id)).toBe(30000);
    expect(map.get(sam.user.id)).toBe(-30000);
    expect(map.get(rahul.user.id) + map.get(alex.user.id) + map.get(sam.user.id)).toBe(0);
  });

  it('returns individual user balances and expenses summaries', async () => {
    const { groupId, alex, rahul } = await setupWithVerifiedExpense();

    const myBal = await request(app)
      .get('/api/v1/users/me/balances')
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(myBal.status).toBe(200);
    expect(myBal.body.data.totalIOwe).toBe(30000);
    expect(myBal.body.data.netBalance).toBe(-30000);

    const myExp = await request(app)
      .get('/api/v1/users/me/expenses?page=1&limit=10')
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(myExp.status).toBe(200);
    expect(myExp.body.data.expenses).toHaveLength(1);
    expect(myExp.body.data.expenses[0].myShare).toBe(30000);

    const gSum = await request(app)
      .get(`/api/v1/groups/${groupId}/summary`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(gSum.status).toBe(200);
    expect(gSum.body.data.totals.totalExpensesAmount).toBe(90000);
  });
});
