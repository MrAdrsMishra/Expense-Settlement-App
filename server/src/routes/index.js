import { Router } from 'express';
import mongoose from 'mongoose';
import { isRedisReady } from '../config/redis.js';
import { authRouter, usersRouter } from './authRoutes.js';
import { groupRouter } from './groupRoutes.js';
import { expenseRouter } from './expenseRoutes.js';
import { paymentRouter } from './paymentRoutes.js';
import { settlementRouter } from './settlementRoutes.js';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      redis: isRedisReady() ? 'connected' : 'disabled_or_disconnected',
    },
  });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/groups', groupRouter);
apiRouter.use('/expenses', expenseRouter);
apiRouter.use('/payments', paymentRouter);
apiRouter.use('/settlements', settlementRouter);
