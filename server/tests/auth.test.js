import request from 'supertest';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb } from './setup.js';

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

describe('Authentication and User Search', () => {
  it('registers a user, normalizes username to lowercase, and does not expose passwordHash', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        username: 'Alex_99',
        email: 'Alex@example.com',
        password: 'Password123!',
        displayName: 'Alex Morgan',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.username).toBe('alex_99');
    expect(res.body.data.user.email).toBe('alex@example.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });

  it('rejects duplicate usernames including case-only duplicates', async () => {
    await request(app).post('/api/v1/auth/register').send({
      username: 'rahul_dev',
      email: 'rahul1@example.com',
      password: 'Password123!',
    });

    const dup = await request(app).post('/api/v1/auth/register').send({
      username: 'RAHUL_DEV',
      email: 'rahul2@example.com',
      password: 'Password123!',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.success).toBe(false);
    expect(dup.body.error.code).toBe('USERNAME_TAKEN');
  });

  it('rejects invalid usernames (special characters or too short)', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      username: 'ab!',
      email: 'bad@example.com',
      password: 'Password123!',
    });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
  });

  it('logs in with either username or email and accesses /auth/me', async () => {
    await request(app).post('/api/v1/auth/register').send({
      username: 'sam_k',
      email: 'sam@example.com',
      password: 'Password123!',
      displayName: 'Sam K',
    });

    const loginByUsername = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SAM_K',
      password: 'Password123!',
    });
    expect(loginByUsername.status).toBe(200);
    expect(loginByUsername.body.data.token).toBeTruthy();

    const loginByEmail = await request(app).post('/api/v1/auth/login').send({
      identifier: 'sam@example.com',
      password: 'Password123!',
    });
    expect(loginByEmail.status).toBe(200);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginByEmail.body.data.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.username).toBe('sam_k');
    expect(meRes.body.data.user.passwordHash).toBeUndefined();
  });

  it('searches users by username without exposing email or passwordHash', async () => {
    const alex = await request(app).post('/api/v1/auth/register').send({
      username: 'alex',
      email: 'alex@example.com',
      password: 'Password123!',
    });
    await request(app).post('/api/v1/auth/register').send({
      username: 'rahul_trip',
      email: 'rahul@example.com',
      password: 'Password123!',
      displayName: 'Rahul Sharma',
    });

    const searchRes = await request(app)
      .get('/api/v1/users/search?q=rahul')
      .set('Authorization', `Bearer ${alex.body.data.token}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.users).toHaveLength(1);
    expect(searchRes.body.data.users[0].username).toBe('rahul_trip');
    expect(searchRes.body.data.users[0].email).toBeUndefined();
    expect(searchRes.body.data.users[0].passwordHash).toBeUndefined();
  });
});
