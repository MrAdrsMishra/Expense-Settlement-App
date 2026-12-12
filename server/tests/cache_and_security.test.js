import request from 'supertest';
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb } from './setup.js';
import { registerUser } from './helpers.js';
import { setCacheClientForTest, cacheKeys } from '../src/services/cacheService.js';

function createMockRedis() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async mGet(keys) {
      return keys.map((k) => (store.has(k) ? store.get(k) : null));
    },
    async set(key, value) {
      store.set(key, value);
      return 'OK';
    },
    async del(keys) {
      const arr = Array.isArray(keys) ? keys : [keys];
      let count = 0;
      for (const k of arr) {
        if (store.delete(k)) count += 1;
      }
      return count;
    },
  };
}

let app;
let mockRedis;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
});

beforeEach(async () => {
  await clearTestDb();
  mockRedis = createMockRedis();
  setCacheClientForTest(mockRedis);
});

afterEach(() => {
  setCacheClientForTest(null);
});

afterAll(async () => {
  await stopTestDb();
});

describe('Redis Caching, Batch Optimization, and Security Hardening', () => {
  it('populates dashboard & group state caches on read and invalidates them on mutations', async () => {
    const alex = await registerUser(app, { username: 'alex' });
    const rahul = await registerUser(app, { username: 'rahul' });

    const gRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ name: 'Cache Trip', memberUsernames: ['rahul'] });
    const groupId = gRes.body.data.group.id;

    // 1. Read group summary, user groups summary, and user balances -> populates Redis keys
    await request(app)
      .get('/api/v1/groups/summary')
      .set('Authorization', `Bearer ${alex.token}`);
    await request(app)
      .get('/api/v1/users/me/balances')
      .set('Authorization', `Bearer ${alex.token}`);
    await request(app)
      .get(`/api/v1/groups/${groupId}/summary`)
      .set('Authorization', `Bearer ${alex.token}`);

    expect(mockRedis.store.has(cacheKeys.groupState(groupId))).toBe(true);
    expect(mockRedis.store.has(cacheKeys.groupSummary(groupId))).toBe(true);
    expect(mockRedis.store.has(cacheKeys.userGroupsSummary(alex.user.id))).toBe(true);
    expect(mockRedis.store.has(cacheKeys.userBalances(alex.user.id))).toBe(true);

    // 2. Creating an expense must invalidate affected group & member caches
    await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alex.token}`)
      .send({
        title: 'Lunch',
        items: [
          {
            name: 'Thali',
            quantity: 1,
            unitPrice: 40000,
            splitType: 'equal',
            participants: [{ userId: alex.user.id }, { userId: rahul.user.id }],
          },
        ],
      });

    expect(mockRedis.store.has(cacheKeys.groupState(groupId))).toBe(false);
    expect(mockRedis.store.has(cacheKeys.groupSummary(groupId))).toBe(false);
    expect(mockRedis.store.has(cacheKeys.userGroupsSummary(alex.user.id))).toBe(false);
    expect(mockRedis.store.has(cacheKeys.userBalances(alex.user.id))).toBe(false);

    // 3. Re-reading returns updated fresh values from MongoDB (never stale cache)
    const balAfter = await request(app)
      .get('/api/v1/users/me/balances')
      .set('Authorization', `Bearer ${rahul.token}`);
    expect(balAfter.status).toBe(200);
    expect(balAfter.body.data.totalIOwe).toBe(20000);
  });

  it('strips NoSQL operator keys ($) from request inputs and exposes db/redis health status', async () => {
    const alex = await registerUser(app, { username: 'alex' });

    // Attempt NoSQL operator injection on login
    const injectionAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: { $ne: '' },
        password: 'Password123!',
      });
    expect(injectionAttempt.status).toBe(422);

    // Health endpoint reports db and redis state
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.data.db).toBe('connected');
    expect(typeof health.body.data.redis).toBe('string');

    // Also test group creation with normal token works
    const okGroup = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alex.token}`)
      .send({ name: 'Safe Group' });
    expect(okGroup.status).toBe(201);
  });
});
