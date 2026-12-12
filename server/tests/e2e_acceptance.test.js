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

describe('Section 17 End-to-End Acceptance Scenario', () => {
  it('executes the complete Weekend Trip scenario from creation to Settled and back to Active', async () => {
    // 1. Create three users: alex, rahul, sam
    const alex = await registerUser(app, { username: 'alex', displayName: 'Alex' });
    const rahul = await registerUser(app, { username: 'rahul', displayName: 'Rahul' });
    const sam = await registerUser(app, { username: 'sam', displayName: 'Sam' });

    // 2. Create group "Weekend Trip" and add all three users
    const groupRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        name: 'Weekend Trip',
        description: 'Section 17 acceptance test trip',
        memberUsernames: ['rahul', 'sam'],
      });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.data.group.id;
    expect(groupRes.body.data.group.status).toBe('active');

    // 3. Create expense:
    //    Pizza: ₹600 — Alex, Rahul, Sam — Equal
    //    Coffee: ₹200 — Alex, Rahul — Equal
    //    Dessert: ₹150 — Sam — Assigned
    const expRes = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Group Dinner',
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
          {
            name: 'Coffee',
            quantity: 1,
            unitPrice: 20000,
            splitType: 'equal',
            participants: [
              { userId: alex.user.id },
              { userId: rahul.user.id },
            ],
          },
          {
            name: 'Dessert',
            quantity: 1,
            unitPrice: 15000,
            splitType: 'assigned',
            participants: [{ userId: sam.user.id }],
          },
        ],
      });

    expect(expRes.status).toBe(201);
    const { expense, memberShares } = expRes.body.data;
    expect(expense.totalAmount).toBe(95000);

    const shareByUser = new Map(memberShares.map((s) => [s.userId, s.finalShare]));
    expect(shareByUser.get(alex.user.id)).toBe(30000);  // ₹300
    expect(shareByUser.get(rahul.user.id)).toBe(30000); // ₹300
    expect(shareByUser.get(sam.user.id)).toBe(35000);   // ₹350

    // 4. Alex records a ₹950 payment to the restaurant
    const payRes = await request(app)
      .post(`/api/v1/expenses/${expense.id}/payments`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        payerType: 'user',
        paidBy: alex.user.id,
        paidTo: { type: 'vendor', vendorName: 'Beachside Restaurant' },
        amount: 95000,
      });

    expect(payRes.status).toBe(201);
    const paymentId = payRes.body.data.payment.id;
    expect(payRes.body.data.payment.status).toBe('pending_approval');

    // 5. Approval sequence: Alex -> pending, Rahul -> pending, Sam -> verified
    const d1 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ decision: 'accept' });
    expect(d1.body.data.payment.status).toBe('pending_approval');

    const d2 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(d2.body.data.payment.status).toBe('pending_approval');

    const d3 = await request(app)
      .post(`/api/v1/payments/${paymentId}/decision`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({ decision: 'accept' });
    expect(d3.body.data.payment.status).toBe('verified');

    // 6. Verify confirmed balances: Alex +₹650, Rahul -₹300, Sam -₹350
    const balAfterPay = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alex.token}`);
    const balMap1 = new Map(balAfterPay.body.data.balances.map((b) => [b.userId, b.netBalance]));
    expect(balMap1.get(alex.user.id)).toBe(65000);
    expect(balMap1.get(rahul.user.id)).toBe(-30000);
    expect(balMap1.get(sam.user.id)).toBe(-35000);

    // 7. Record & complete settlements: Rahul -> Alex ₹300, Sam -> Alex ₹350
    const sRahul = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        paidBy: { type: 'user', userId: rahul.user.id },
        paidTo: alex.user.id,
        amount: 30000,
      });
    expect(sRahul.status).toBe(201);

    const sSam = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({
        paidBy: { type: 'user', userId: sam.user.id },
        paidTo: alex.user.id,
        amount: 35000,
      });
    expect(sSam.status).toBe(201);

    await request(app)
      .post(`/api/v1/settlements/${sRahul.body.data.settlement.id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);
    await request(app)
      .post(`/api/v1/settlements/${sSam.body.data.settlement.id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);

    // 8. All three balances must be zero and group must appear in Settled
    const balFinal = await request(app)
      .get(`/api/v1/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alex.token}`);
    for (const b of balFinal.body.data.balances) {
      expect(b.netBalance).toBe(0);
    }
    expect(balFinal.body.data.status).toBe('settled');

    const settledList = await request(app)
      .get('/api/v1/groups?status=settled')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(settledList.body.data.groups.map((g) => g.id)).toContain(groupId);

    const activeListBefore = await request(app)
      .get('/api/v1/groups?status=active')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(activeListBefore.body.data.groups.map((g) => g.id)).not.toContain(groupId);

    // 9. Create a new expense in the same group -> must return to Active
    const exp2Res = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({
        title: 'Return Cab',
        items: [
          {
            name: 'Airport Taxi',
            quantity: 1,
            unitPrice: 30000,
            splitType: 'equal',
            participants: [
              { userId: alex.user.id },
              { userId: rahul.user.id },
              { userId: sam.user.id },
            ],
          },
        ],
      });
    expect(exp2Res.status).toBe(201);

    const activeListAfter = await request(app)
      .get('/api/v1/groups?status=active')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(activeListAfter.body.data.groups.map((g) => g.id)).toContain(groupId);

    const settledListAfter = await request(app)
      .get('/api/v1/groups?status=settled')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(settledListAfter.body.data.groups.map((g) => g.id)).not.toContain(groupId);
  });
});
