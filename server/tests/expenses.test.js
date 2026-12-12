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

async function setupGroupWithThreeUsers() {
  const alex = await registerUser(app, { username: 'alex' });
  const rahul = await registerUser(app, { username: 'rahul' });
  const sam = await registerUser(app, { username: 'sam' });

  const gRes = await request(app)
    .post('/api/v1/groups')
    .set('Authorization', `Bearer ${alex.token}`)
    .send({
      name: 'Weekend Trip',
      memberUsernames: ['rahul', 'sam'],
    });

  return {
    groupId: gRes.body.data.group.id,
    alex,
    rahul,
    sam,
  };
}

describe('Expenses, Items, Splits, Initial Payments, and Editing', () => {
  it('creates an expense with multiple items, distinct participants, and mixed split methods', async () => {
    const { groupId, alex, rahul, sam } = await setupGroupWithThreeUsers();

    const res = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Dinner & Drinks',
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
            quantity: 2,
            unitPrice: 10000,
            splitType: 'percentage',
            participants: [
              { userId: alex.user.id, value: 60 },
              { userId: rahul.user.id, value: 40 },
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

    expect(res.status).toBe(201);
    const { expense, items, memberShares } = res.body.data;
    // subtotal = 60000 + 20000 + 15000 = 95000; adjustmentTotal = 0
    expect(expense.subtotal).toBe(95000);
    expect(expense.adjustmentTotal).toBe(0);
    expect(expense.totalAmount).toBe(95000);
    expect(items).toHaveLength(3);

    const totalAllocated = memberShares.reduce((s, m) => s + m.finalShare, 0);
    expect(totalAllocated).toBe(expense.totalAmount);
  });

  it('captures initial payments to vendor or group member during expense creation and enforces approval & cap', async () => {
    const { groupId, alex, rahul, sam } = await setupGroupWithThreeUsers();

    // Reject if initial vendor payments exceed expense total
    const overPay = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Overpaid Dinner',
        items: [
          {
            name: 'Dinner',
            quantity: 1,
            unitPrice: 50000,
            splitType: 'equal',
            participants: [{ userId: alex.user.id }, { userId: rahul.user.id }],
          },
        ],
        payments: [
          {
            payerType: 'user',
            paidBy: alex.user.id,
            paidTo: { type: 'vendor', vendorName: 'Cafe' },
            amount: 60000,
          },
        ],
      });
    expect(overPay.status).toBe(422);
    expect(overPay.body.error.code).toBe('EXCEEDS_EXPENSE_TOTAL');

    // Create expense with 2 instant vendor payments (Alex 60000 + Rahul 35000 = 95000)
    const okRes = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Dinner With Instant Payments',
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
            name: 'Dessert',
            quantity: 1,
            unitPrice: 35000,
            splitType: 'assigned',
            participants: [{ userId: sam.user.id }],
          },
        ],
        payments: [
          {
            payerType: 'user',
            paidBy: alex.user.id,
            paidTo: { type: 'vendor', vendorName: 'Bistro' },
            amount: 60000,
          },
          {
            payerType: 'user',
            paidBy: rahul.user.id,
            paidTo: { type: 'vendor', vendorName: 'Bistro' },
            amount: 35000,
          },
        ],
      });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.payments).toHaveLength(2);
    expect(okRes.body.data.payments[0].status).toBe('pending_approval');
    expect(okRes.body.data.payments[1].status).toBe('pending_approval');

    // Acceptance by another required participant verifies the instant payment (creator/payer cannot self-approve)
    const alexPayment = okRes.body.data.payments.find(
      (p) => p.paidBy?.id === alex.user.id
    );
    const finalDecision = await request(app)
      .post(`/api/v1/payments/${alexPayment.id}/decision`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ decision: 'accept' });
    expect(finalDecision.status).toBe(200);
    expect(finalDecision.body.data.payment.status).toBe('verified');
  });

  it('rejects invalid percentages, invalid custom totals, and non-group participants', async () => {
    const { groupId, alex, rahul } = await setupGroupWithThreeUsers();
    const outsider = await registerUser(app, { username: 'outsider' });

    const badPct = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Bad Pct',
        items: [
          {
            name: 'Item 1',
            quantity: 1,
            unitPrice: 10000,
            splitType: 'percentage',
            participants: [
              { userId: alex.user.id, value: 50 },
              { userId: rahul.user.id, value: 30 },
            ],
          },
        ],
      });
    expect(badPct.status).toBe(422);

    const badCustom = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Bad Custom',
        items: [
          {
            name: 'Item 1',
            quantity: 1,
            unitPrice: 10000,
            splitType: 'custom',
            participants: [
              { userId: alex.user.id, value: 4000 },
              { userId: rahul.user.id, value: 5000 },
            ],
          },
        ],
      });
    expect(badCustom.status).toBe(422);

    const badParticipant = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Outsider',
        items: [
          {
            name: 'Item 1',
            quantity: 1,
            unitPrice: 10000,
            splitType: 'assigned',
            participants: [{ userId: outsider.user.id }],
          },
        ],
      });
    expect(badParticipant.status).toBe(422);
  });

  it('recalculates shares when editing or soft-voiding an item and rejects unauthorized edits', async () => {
    const { groupId, alex, rahul, sam } = await setupGroupWithThreeUsers();

    // Rahul (non-admin member) creates an expense
    const createRes = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        title: 'Group Snacks',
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
            name: 'Soda',
            quantity: 1,
            unitPrice: 15000,
            splitType: 'assigned',
            participants: [{ userId: sam.user.id }],
          },
        ],
      });

    const expenseId = createRes.body.data.expense.id;
    const sodaItem = createRes.body.data.items.find((i) => i.name === 'Soda');

    // Sam (neither creator nor admin) cannot edit or void
    const samEdit = await request(app)
      .patch(`/api/v1/expenses/${expenseId}/items/${sodaItem.id}`)
      .set('Authorization', `Bearer ${sam.token}`)
      .send({ unitPrice: 10000 });
    expect(samEdit.status).toBe(403);

    // Rahul (creator) edits Soda price -> 20000
    const rahulEdit = await request(app)
      .patch(`/api/v1/expenses/${expenseId}/items/${sodaItem.id}`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ unitPrice: 20000 });
    expect(rahulEdit.status).toBe(200);
    expect(rahulEdit.body.data.expense.totalAmount).toBe(80000);

    // Admin Alex soft-voids Soda
    const voidRes = await request(app)
      .delete(`/api/v1/expenses/${expenseId}/items/${sodaItem.id}`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(voidRes.status).toBe(200);
    expect(voidRes.body.data.expense.totalAmount).toBe(60000);
    const voidedItem = voidRes.body.data.items.find((i) => i.id === sodaItem.id);
    expect(voidedItem.status).toBe('voided');
    expect(voidedItem.shares).toHaveLength(0);
  });
});
