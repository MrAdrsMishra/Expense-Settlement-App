import { Router } from 'express';
import * as groupController from '../controllers/groupController.js';
import * as expenseController from '../controllers/expenseController.js';
import * as settlementController from '../controllers/settlementController.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createGroupSchema,
  updateGroupSchema,
  listGroupsQuerySchema,
  addGroupMemberSchema,
} from '../validators/groupValidators.js';
import {
  createExpenseSchema,
  listExpensesQuerySchema,
} from '../validators/expenseValidators.js';
import {
  createSettlementSchema,
  listSettlementsQuerySchema,
} from '../validators/settlementValidators.js';

export const groupRouter = Router();

groupRouter.use(requireAuth);

groupRouter.post('/', validate(createGroupSchema), groupController.createGroup);
groupRouter.get('/', validate(listGroupsQuerySchema, 'query'), groupController.listGroups);
groupRouter.get('/summary', groupController.getGroupsSummary);
groupRouter.get('/:groupId', groupController.getGroupById);
groupRouter.patch('/:groupId', validate(updateGroupSchema), groupController.updateGroup);
groupRouter.get('/:groupId/members', groupController.listMembers);
groupRouter.post('/:groupId/members', validate(addGroupMemberSchema), groupController.addMember);
groupRouter.delete('/:groupId/members/:userId', groupController.removeMember);

groupRouter.post('/:groupId/expenses', validate(createExpenseSchema), expenseController.createExpense);
groupRouter.get(
  '/:groupId/expenses',
  validate(listExpensesQuerySchema, 'query'),
  expenseController.listGroupExpenses
);

groupRouter.get('/:groupId/balances', settlementController.getGroupBalances);
groupRouter.get('/:groupId/summary', settlementController.getGroupSummary);
groupRouter.post(
  '/:groupId/settlements',
  validate(createSettlementSchema),
  settlementController.createSettlement
);
groupRouter.get(
  '/:groupId/settlements',
  validate(listSettlementsQuerySchema, 'query'),
  settlementController.listGroupSettlements
);
