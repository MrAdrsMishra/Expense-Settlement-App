import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import * as settlementController from '../controllers/settlementController.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { registerSchema, loginSchema, userSearchQuerySchema } from '../validators/authValidators.js';
import { userExpensesQuerySchema } from '../validators/settlementValidators.js';

export const authRouter = Router();
export const usersRouter = Router();

authRouter.post('/register', authRateLimiter, validate(registerSchema), authController.register);
authRouter.post('/login', authRateLimiter, validate(loginSchema), authController.login);
authRouter.get('/me', requireAuth, authController.getMe);

usersRouter.get('/search', requireAuth, validate(userSearchQuerySchema, 'query'), authController.searchUsers);
usersRouter.get('/me/balances', requireAuth, settlementController.getMyBalances);
usersRouter.get(
  '/me/expenses',
  requireAuth,
  validate(userExpensesQuerySchema, 'query'),
  settlementController.getMyExpenses
);
