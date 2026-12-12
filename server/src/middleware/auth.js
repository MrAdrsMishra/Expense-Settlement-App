import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Errors } from '../utils/errors.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw Errors.unauthorized('Missing or invalid authorization header');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw Errors.unauthorized('Missing authentication token');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw Errors.unauthorized('Invalid or expired authentication token');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw Errors.unauthorized('User account no longer exists');
  }

  req.user = user;
  next();
});
