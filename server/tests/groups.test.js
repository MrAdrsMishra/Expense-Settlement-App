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

describe('Groups, Members, Permissions, and Pagination', () => {
  it('enforces group visibility only for active members and role permissions for member management', async () => {
    const alex = await registerUser(app, { username: 'alex' });
    const rahul = await registerUser(app, { username: 'rahul' });
    const sam = await registerUser(app, { username: 'sam' });

    const createRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ name: 'Weekend Trip', description: 'Goa trip' });

    expect(createRes.status).toBe(201);
    const groupId = createRes.body.data.group.id;
    expect(createRes.body.data.group.status).toBe('active');
    expect(createRes.body.data.group.memberCount).toBe(1);

    // Non-member Rahul cannot view group
    const outsiderView = await request(app)
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(outsiderView.status).toBe(403);

    // Admin Alex adds Rahul as member
    const addRahul = await request(app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ username: 'rahul' });
    expect(addRahul.status).toBe(201);

    // Non-admin Rahul cannot add Sam or edit group
    const nonAdminAdd = await request(app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ username: 'sam' });
    expect(nonAdminAdd.status).toBe(403);

    const nonAdminPatch = await request(app)
      .patch(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ name: 'Hacked' });
    expect(nonAdminPatch.status).toBe(403);

    // Admin Alex adds Sam then removes Rahul (soft-remove)
    await request(app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ username: 'sam' });

    const removeRahul = await request(app)
      .delete(`/api/v1/groups/${groupId}/members/${rahul.user.id}`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(removeRahul.status).toBe(200);
    expect(removeRahul.body.data.status).toBe('removed');

    // Removed Rahul no longer sees group in list or details
    const rahulGroups = await request(app)
      .get('/api/v1/groups')
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(rahulGroups.body.data.groups).toHaveLength(0);
  });

  it('supports Active/Settled filtering, search, and server-side pagination', async () => {
    const alex = await registerUser(app, { username: 'alex' });

    // Create 14 groups
    for (let i = 1; i <= 14; i += 1) {
      await request(app)
        .post('/api/v1/groups')
        .set('Authorization', `Bearer ${alex.token}`)
        .send({ name: i <= 3 ? `Goa Trip ${i}` : `Dinner ${i}` });
    }

    const page1 = await request(app)
      .get('/api/v1/groups?status=active&page=1&limit=10')
      .set('Authorization', `Bearer ${alex.token}`);

    expect(page1.status).toBe(200);
    expect(page1.body.data.groups).toHaveLength(10);
    expect(page1.body.data.pagination).toEqual({
      page: 1,
      limit: 10,
      totalItems: 14,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const page2 = await request(app)
      .get('/api/v1/groups?status=active&page=2&limit=10')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(page2.body.data.groups).toHaveLength(4);
    expect(page2.body.data.pagination.hasNextPage).toBe(false);
    expect(page2.body.data.pagination.hasPreviousPage).toBe(true);

    // Search filter
    const searchRes = await request(app)
      .get('/api/v1/groups?status=active&search=goa')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(searchRes.body.data.groups).toHaveLength(3);

    // Settled groups should be 0 when groups have no financial activity
    const settledRes = await request(app)
      .get('/api/v1/groups?status=settled')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(settledRes.body.data.groups).toHaveLength(0);

    // Summary endpoint
    const summaryRes = await request(app)
      .get('/api/v1/groups/summary')
      .set('Authorization', `Bearer ${alex.token}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.activeCount).toBe(14);
    expect(summaryRes.body.data.settledCount).toBe(0);
  });

  it('prevents a member from leaving or being removed while they owe unpaid expenses, and allows leaving once settled', async () => {
    const alex = await registerUser(app, { username: 'alex' });
    const rahul = await registerUser(app, { username: 'rahul' });

    const gRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ name: 'Roommates', memberUsernames: ['rahul'] });
    const groupId = gRes.body.data.group.id;

    // Expense of 60000 split equally -> each owes 30000, and Alex paid vendor 60000 (verified)
    const expRes = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Electricity Bill',
        items: [
          {
            name: 'Bill',
            quantity: 1,
            unitPrice: 60000,
            splitType: 'equal',
            participants: [{ userId: alex.user.id }, { userId: rahul.user.id }],
          },
        ],
        payments: [
          {
            payerType: 'user',
            paidBy: alex.user.id,
            paidTo: { type: 'vendor', vendorName: 'PowerCo' },
            amount: 60000,
          },
        ],
      });
    const paymentId = expRes.body.data.payments[0].id;
    await request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${alex.token}`).send({ decision: 'accept' });
    await request(app).post(`/api/v1/payments/${paymentId}/decision`).set('Authorization', `Bearer ${rahul.token}`).send({ decision: 'accept' });

    // Rahul owes 30000 -> Rahul tries to leave -> rejected!
    const rahulLeaveBlocked = await request(app)
      .delete(`/api/v1/groups/${groupId}/members/${rahul.user.id}`)
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(rahulLeaveBlocked.status).toBe(422);
    expect(rahulLeaveBlocked.body.error.code).toBe('UNPAID_BALANCE_CANNOT_LEAVE');

    // Admin Alex also cannot remove Rahul while Rahul owes money
    const adminRemoveBlocked = await request(app)
      .delete(`/api/v1/groups/${groupId}/members/${rahul.user.id}`)
      .set('Authorization', `Bearer ${alex.token}`);
    expect(adminRemoveBlocked.status).toBe(422);

    // Rahul settles 30000 with Alex
    const settleRes = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({
        paidBy: { type: 'user', userId: rahul.user.id },
        paidTo: alex.user.id,
        amount: 30000,
      });
    await request(app)
      .post(`/api/v1/settlements/${settleRes.body.data.settlement.id}/complete`)
      .set('Authorization', `Bearer ${alex.token}`);

    // Now Rahul's balance is 0 -> Rahul can leave cleanly!
    const rahulLeaveOk = await request(app)
      .delete(`/api/v1/groups/${groupId}/members/${rahul.user.id}`)
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(rahulLeaveOk.status).toBe(200);
    expect(rahulLeaveOk.body.data.status).toBe('removed');
  });
});
