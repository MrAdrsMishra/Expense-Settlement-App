import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as paymentService from '../services/paymentService.js';

export const createPayment = asyncHandler(async (req, res) => {
  const result = await paymentService.createPayment(req.params.expenseId, req.user._id, req.body);
  return sendSuccess(res, result, 201);
});

export const listExpensePayments = asyncHandler(async (req, res) => {
  const result = await paymentService.listExpensePayments(req.params.expenseId, req.user._id);
  return sendSuccess(res, result);
});

export const listPendingApprovals = asyncHandler(async (req, res) => {
  const result = await paymentService.listPendingApprovalsForUser(req.user._id, req.query);
  return sendSuccess(res, result);
});

export const getPaymentApprovals = asyncHandler(async (req, res) => {
  const result = await paymentService.getPaymentApprovals(req.params.paymentId, req.user._id);
  return sendSuccess(res, result);
});

export const submitDecision = asyncHandler(async (req, res) => {
  const result = await paymentService.submitPaymentDecision(
    req.params.paymentId,
    req.user._id,
    req.body.decision
  );
  return sendSuccess(res, result);
});

export const cancelPayment = asyncHandler(async (req, res) => {
  const result = await paymentService.cancelPayment(req.params.paymentId, req.user._id);
  return sendSuccess(res, result);
});

export const reversePayment = asyncHandler(async (req, res) => {
  const result = await paymentService.reversePayment(
    req.params.paymentId,
    req.user._id,
    req.body.reason
  );
  return sendSuccess(res, result);
});
