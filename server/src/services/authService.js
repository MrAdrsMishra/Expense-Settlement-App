import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User, toPublicUser } from '../models/User.js';
import { Errors } from '../utils/errors.js';

const BCRYPT_ROUNDS = 10;

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      username: user.username,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export async function registerUser({ username, email, password, displayName }) {
  const normalizedUsername = username.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await User.findOne({
    $or: [{ username: normalizedUsername }, { email: normalizedEmail }],
  }).lean();

  if (existing) {
    if (existing.username === normalizedUsername) {
      throw Errors.conflict(
        'Username is already taken',
        [{ field: 'username', message: 'Username is already taken' }],
        'USERNAME_TAKEN'
      );
    }
    throw Errors.conflict(
      'Email is already registered',
      [{ field: 'email', message: 'Email is already registered' }],
      'EMAIL_TAKEN'
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await User.create({
    username: normalizedUsername,
    email: normalizedEmail,
    passwordHash,
    displayName: displayName?.trim() || normalizedUsername,
  });

  const token = signToken(user);
  return {
    user: toPublicUser(user, { includeEmail: true }),
    token,
  };
}

export async function loginUser({ identifier, usernameOrEmail, username, email, password }) {
  const rawIdentifier = (identifier || usernameOrEmail || username || email || '').trim().toLowerCase();
  if (!rawIdentifier) {
    throw Errors.unprocessable('Username or email is required', [
      { field: 'identifier', message: 'Username or email is required' },
    ]);
  }

  const query = rawIdentifier.includes('@')
    ? { email: rawIdentifier }
    : { username: rawIdentifier };

  const user = await User.findOne(query).select('+passwordHash');
  if (!user) {
    throw Errors.unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw Errors.unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const token = signToken(user);
  return {
    user: toPublicUser(user, { includeEmail: true }),
    token,
  };
}

export async function searchUsers({ q, limit = 10, excludeUserId = null }) {
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'i');

  const filter = {
    $or: [{ username: regex }, { displayName: regex }],
  };
  if (excludeUserId) {
    filter._id = { $ne: excludeUserId };
  }

  const users = await User.find(filter)
    .sort({ username: 1 })
    .limit(limit)
    .lean();

  return users.map((user) => toPublicUser(user, { includeEmail: false }));
}
