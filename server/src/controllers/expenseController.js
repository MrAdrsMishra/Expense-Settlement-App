import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as expenseService from '../services/expenseService.js';

export const createExpense = asyncHandler(async (req, res) => {
  const result = await expenseService.createExpense(req.params.groupId, req.user._id, req.body);
  return sendSuccess(res, result, 201);
});

export const listGroupExpenses = asyncHandler(async (req, res) => {
  const result = await expenseService.listGroupExpenses(
    req.params.groupId,
    req.user._id,
    req.query
  );
  return sendSuccess(res, result);
});

export const getExpenseById = asyncHandler(async (req, res) => {
  const result = await expenseService.getExpenseById
    ? await expenseService.getExpenseById(req.params.expenseId, req.user._id)
    : await expenseService.getExpenseDetails(req.params.expenseId, req.user._id);
  return sendSuccess(res, result);
});

export const updateExpense = asyncHandler(async (req, res) => {
  const result = await expenseService.updateExpense(req.params.expenseId, req.user._id, req.body);
  return sendSuccess(res, result);
});

export const addExpenseItem = asyncHandler(async (req, res) => {
  const result = await expenseService.addExpenseItem(req.params.expenseId, req.user._id, req.body);
  return sendSuccess(res, result, 201);
});

export const updateExpenseItem = asyncHandler(async (req, res) => {
  const result = await expenseService.updateExpenseItem(
    req.params.expenseId,
    req.params.itemId,
    req.user._id,
    req.body
  );
  return sendSuccess(res, result);
});

export const voidExpenseItem = asyncHandler(async (req, res) => {
  const result = await expenseService.voidExpenseItem(
    req.params.expenseId,
    req.params.itemId,
    req.user._id
  );
  return sendSuccess(res, result);
});
