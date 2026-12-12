import request from 'supertest';

export async function registerUser(app, { username, email, password = 'Password123!', displayName }) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({
      username,
      email: email || `${username.toLowerCase()}@example.com`,
      password,
      displayName: displayName || username,
    });
  if (res.status !== 201) {
    throw new Error(`Failed to register ${username}: ${JSON.stringify(res.body)}`);
  }
  return {
    user: res.body.data.user,
    token: res.body.data.token,
  };
}
