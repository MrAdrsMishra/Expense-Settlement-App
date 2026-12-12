import { Router } from 'express';
import * as expenseController from '../controllers/expenseController.js';
import * as paymentController from '../controllers/paymentController.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  updateExpenseSchema,
  expenseItemInputSchema,
  updateExpenseItemSchema,
} from '../validators/expenseValidators.js';
import { createPaymentSchema } from '../validators/paymentValidators.js';

export const expenseRouter = Router();

expenseRouter.use(requireAuth);

expenseRouter.get('/:expenseId', expenseController.getExpenseById);
expenseRouter.patch('/:expenseId', validate(updateExpenseSchema), expenseController.updateExpense);
expenseRouter.post('/:expenseId/items', validate(expenseItemInputSchema), expenseController.addExpenseItem);
expenseRouter.patch(
  '/:expenseId/items/:itemId',
  validate(updateExpenseItemSchema),
  expenseController.updateExpenseItem
);
expenseRouter.delete('/:expenseId/items/:itemId', expenseController.voidExpenseItem);

expenseRouter.post(
  '/:expenseId/payments',
  validate(createPaymentSchema),
  paymentController.createPayment
);
expenseRouter.get('/:expenseId/payments', paymentController.listExpensePayments);
