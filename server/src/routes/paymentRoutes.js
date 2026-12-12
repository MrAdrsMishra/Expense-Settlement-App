import { Router } from 'express';
import * as paymentController from '../controllers/paymentController.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  paymentDecisionSchema,
  pendingApprovalsQuerySchema,
  reversePaymentSchema,
} from '../validators/paymentValidators.js';

export const paymentRouter = Router();

paymentRouter.use(requireAuth);

paymentRouter.get(
  '/pending-approvals',
  validate(pendingApprovalsQuerySchema, 'query'),
  paymentController.listPendingApprovals
);
paymentRouter.get('/:paymentId/approvals', paymentController.getPaymentApprovals);
paymentRouter.post(
  '/:paymentId/decision',
  validate(paymentDecisionSchema),
  paymentController.submitDecision
);
paymentRouter.post('/:paymentId/cancel', paymentController.cancelPayment);
paymentRouter.post(
  '/:paymentId/reverse',
  validate(reversePaymentSchema),
  paymentController.reversePayment
);
