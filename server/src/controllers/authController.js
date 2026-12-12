import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { toPublicUser } from '../models/User.js';
import * as authService from '../services/authService.js';

export const register = asyncHandler(async (req, res) => {
  const result = await authService.registerUser(req.body);
  return sendSuccess(res, result, 201);
});

export const login = asyncHandler(async (req, res) => {
  const result = await authService.loginUser(req.body);
  return sendSuccess(res, result, 200);
});

export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    user: toPublicUser(req.user, { includeEmail: true }),
  });
});

export const searchUsers = asyncHandler(async (req, res) => {
  const users = await authService.searchUsers({
    q: req.query.q,
    limit: req.query.limit,
    excludeUserId: req.user._id,
  });
  return sendSuccess(res, { users });
});
