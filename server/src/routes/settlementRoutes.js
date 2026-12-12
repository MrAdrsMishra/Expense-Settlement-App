import { Router } from 'express';
import * as settlementController from '../controllers/settlementController.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { reverseSettlementSchema } from '../validators/settlementValidators.js';

export const settlementRouter = Router();

settlementRouter.use(requireAuth);

settlementRouter.get('/:settlementId', settlementController.getSettlementById);
settlementRouter.post('/:settlementId/complete', settlementController.completeSettlement);
settlementRouter.post('/:settlementId/cancel', settlementController.cancelSettlement);
settlementRouter.post(
  '/:settlementId/reverse',
  validate(reverseSettlementSchema),
  settlementController.reverseSettlement
);
