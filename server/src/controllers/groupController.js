import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as groupService from '../services/groupService.js';

export const createGroup = asyncHandler(async (req, res) => {
  const result = await groupService.createGroup(req.body, req.user);
  return sendSuccess(res, result, 201);
});

export const listGroups = asyncHandler(async (req, res) => {
  const result = await groupService.listUserGroups(req.user._id, req.query);
  return sendSuccess(res, result);
});

export const getGroupsSummary = asyncHandler(async (req, res) => {
  const summary = await groupService.getUserGroupsSummary(req.user._id);
  return sendSuccess(res, summary);
});

export const getGroupById = asyncHandler(async (req, res) => {
  const result = await groupService.getGroupDetails(req.params.groupId, req.user._id);
  return sendSuccess(res, result);
});

export const updateGroup = asyncHandler(async (req, res) => {
  const result = await groupService.updateGroup(req.params.groupId, req.user._id, req.body);
  return sendSuccess(res, result);
});

export const listMembers = asyncHandler(async (req, res) => {
  const members = await groupService.listGroupMembers(req.params.groupId, req.user._id);
  return sendSuccess(res, { members });
});

export const addMember = asyncHandler(async (req, res) => {
  const result = await groupService.addGroupMember(req.params.groupId, req.user._id, req.body);
  return sendSuccess(res, result, 201);
});

export const removeMember = asyncHandler(async (req, res) => {
  const result = await groupService.removeGroupMember(
    req.params.groupId,
    req.user._id,
    req.params.userId
  );
  return sendSuccess(res, result);
});
