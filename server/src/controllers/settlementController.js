import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as settlementService from '../services/settlementService.js';
import * as summaryService from '../services/summaryService.js';

export const createSettlement = asyncHandler(async (req, res) => {
  const result = await settlementService.createSettlement(
    req.params.groupId,
    req.user._id,
    req.body
  );
  return sendSuccess(res, result, 201);
});

export const listGroupSettlements = asyncHandler(async (req, res) => {
  const result = await settlementService.listGroupSettlements(
    req.params.groupId,
    req.user._id,
    req.query
  );
  return sendSuccess(res, result);
});

export const getSettlementById = asyncHandler(async (req, res) => {
  const result = await settlementService.getSettlementDetails(
    req.params.settlementId,
    req.user._id
  );
  return sendSuccess(res, result);
});

export const completeSettlement = asyncHandler(async (req, res) => {
  const result = await settlementService.completeSettlement(
    req.params.settlementId,
    req.user._id
  );
  return sendSuccess(res, result);
});

export const cancelSettlement = asyncHandler(async (req, res) => {
  const result = await settlementService.cancelSettlement(
    req.params.settlementId,
    req.user._id
  );
  return sendSuccess(res, result);
});

export const reverseSettlement = asyncHandler(async (req, res) => {
  const result = await settlementService.reverseSettlement(
    req.params.settlementId,
    req.user._id,
    req.body.reason
  );
  return sendSuccess(res, result);
});

export const getGroupBalances = asyncHandler(async (req, res) => {
  const result = await summaryService.getGroupBalances(req.params.groupId, req.user._id);
  return sendSuccess(res, result);
});

export const getGroupSummary = asyncHandler(async (req, res) => {
  const result = await summaryService.getGroupSummary(req.params.groupId, req.user._id);
  return sendSuccess(res, result);
});

export const getMyBalances = asyncHandler(async (req, res) => {
  const result = await summaryService.getUserBalances(req.user._id);
  return sendSuccess(res, result);
});

export const getMyExpenses = asyncHandler(async (req, res) => {
  const result = await summaryService.getUserExpenses(req.user._id, req.query);
  return sendSuccess(res, result);
});
