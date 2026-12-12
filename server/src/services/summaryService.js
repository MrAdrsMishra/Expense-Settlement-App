import { GroupMember } from '../models/GroupMember.js';
import { Group } from '../models/Group.js';
import { Expense } from '../models/Expense.js';
import { ExpenseShare } from '../models/ExpenseShare.js';
import { ExpenseItem } from '../models/ExpenseItem.js';
import { toPublicUser } from '../models/User.js';
import { buildPagination } from '../utils/response.js';
import { requireGroupMembership } from './groupService.js';
import {
  computeGroupFinancialState,
  computeGroupsFinancialStates,
  getUserPendingApprovalCountsByGroup,
} from './balanceService.js';
import { cacheKeys, getCached, setCached } from './cacheService.js';

/**
 * Computes greedy minimum-transfer suggested settlements for positive/negative member balances.
 */
function buildSuggestedSettlements(balances) {
  const debtors = balances
    .filter((b) => b.netBalance < 0)
    .map((b) => ({ user: b.user, userId: b.userId, amount: Math.abs(b.netBalance) }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter((b) => b.netBalance > 0)
    .map((b) => ({ user: b.user, userId: b.userId, amount: b.netBalance }))
    .sort((a, b) => b.amount - a.amount);

  const suggestions = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const transfer = Math.min(debtors[i].amount, creditors[j].amount);
    if (transfer > 0) {
      suggestions.push({
        from: debtors[i].user,
        fromUserId: debtors[i].userId,
        to: creditors[j].user,
        toUserId: creditors[j].userId,
        amount: transfer,
      });
    }
    debtors[i].amount -= transfer;
    creditors[j].amount -= transfer;
    if (debtors[i].amount === 0) i += 1;
    if (creditors[j].amount === 0) j += 1;
  }

  return suggestions;
}

export async function getGroupBalances(groupId, actorUserId) {
  await requireGroupMembership(groupId, actorUserId);
  const state = await computeGroupFinancialState(groupId);
  const suggestedSettlements = buildSuggestedSettlements(state.balances);

  return {
    ...state,
    suggestedSettlements,
  };
}

export async function getGroupSummary(groupId, actorUserId) {
  const { group } = await requireGroupMembership(groupId, actorUserId);

  const cacheKey = cacheKeys.groupSummary(groupId.toString());
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  const [state, recentExpenses, activeMemberCount] = await Promise.all([
    computeGroupFinancialState(groupId),
    Expense.find({ groupId, status: 'active' })
      .populate('createdBy', 'username displayName avatarUrl')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    GroupMember.countDocuments({ groupId, status: 'active' }),
  ]);

  const result = {
    group: {
      id: group._id.toString(),
      name: group.name,
      description: group.description || '',
      currency: group.currency,
      status: state.status,
      memberCount: activeMemberCount,
    },
    totals: state.totals,
    balances: state.balances,
    suggestedSettlements: buildSuggestedSettlements(state.balances),
    recentExpenses: recentExpenses.map((e) => ({
      id: e._id.toString(),
      title: e.title,
      totalAmount: e.totalAmount,
      createdBy: e.createdBy ? toPublicUser(e.createdBy) : null,
      createdAt: e.createdAt,
    })),
  };

  await setCached(cacheKey, result);
  return result;
}

export async function getUserBalances(actorUserId) {
  const cacheKey = cacheKeys.userBalances(actorUserId.toString());
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  const memberships = await GroupMember.find({
    userId: actorUserId,
    status: 'active',
  })
    .select('groupId')
    .lean();

  if (memberships.length === 0) {
    const emptyResult = {
      totalOwedToMe: 0,
      totalIOwe: 0,
      netBalance: 0,
      pendingApprovalCount: 0,
      groupBalances: [],
    };
    await setCached(cacheKey, emptyResult);
    return emptyResult;
  }

  const groupIds = memberships.map((m) => m.groupId);
  const [groups, pendingCounts, statesMap] = await Promise.all([
    Group.find({ _id: { $in: groupIds } }).sort({ updatedAt: -1, _id: -1 }).lean(),
    getUserPendingApprovalCountsByGroup(actorUserId, groupIds),
    computeGroupsFinancialStates(groupIds),
  ]);

  let totalOwedToMe = 0;
  let totalIOwe = 0;
  let pendingApprovalCount = 0;

  const groupBalances = groups.map((g) => {
    const gid = g._id.toString();
    const state = statesMap.get(gid);
    const myEntry = state.balances.find((b) => b.userId === actorUserId.toString());
    const net = myEntry ? myEntry.netBalance : 0;

    if (net > 0) totalOwedToMe += net;
    else if (net < 0) totalIOwe += Math.abs(net);

    const pCount = pendingCounts.get(gid) || 0;
    pendingApprovalCount += pCount;

    return {
      groupId: gid,
      groupName: g.name,
      status: state.status,
      netBalance: net,
      confirmedSharesOwed: myEntry ? myEntry.confirmedSharesOwed : 0,
      verifiedFundingCredited: myEntry ? myEntry.verifiedFundingCredited : 0,
      pendingFundingCredited: myEntry ? myEntry.pendingFundingCredited : 0,
      pendingApprovalCount: pCount,
    };
  });

  const result = {
    totalOwedToMe,
    totalIOwe,
    netBalance: totalOwedToMe - totalIOwe,
    pendingApprovalCount,
    groupBalances,
  };

  await setCached(cacheKey, result);
  return result;
}

export async function getUserExpenses(actorUserId, { page = 1, limit = 10 }) {
  const memberships = await GroupMember.find({
    userId: actorUserId,
    status: 'active',
  })
    .select('groupId')
    .lean();
  const activeGroupIds = memberships.map((m) => m.groupId);

  if (activeGroupIds.length === 0) {
    return {
      expenses: [],
      pagination: buildPagination({ page, limit, totalItems: 0 }),
    };
  }

  const userShares = await ExpenseShare.find({
    userId: actorUserId,
    groupId: { $in: activeGroupIds },
  }).lean();

  const activeItems = await ExpenseItem.find({
    _id: { $in: userShares.map((s) => s.expenseItemId) },
    status: 'active',
  })
    .select('_id')
    .lean();
  const activeItemSet = new Set(activeItems.map((i) => i._id.toString()));

  const shareByExpense = new Map();
  for (const s of userShares) {
    if (!activeItemSet.has(s.expenseItemId.toString())) continue;
    const eid = s.expenseId.toString();
    shareByExpense.set(eid, (shareByExpense.get(eid) || 0) + s.finalShare);
  }

  const participatingExpenseIds = Array.from(shareByExpense.keys());
  const filter = {
    groupId: { $in: activeGroupIds },
    status: 'active',
    $or: [{ _id: { $in: participatingExpenseIds } }, { createdBy: actorUserId }],
  };

  const [totalItems, expenses] = await Promise.all([
    Expense.countDocuments(filter),
    Expense.find(filter)
      .populate('groupId', 'name')
      .populate('createdBy', 'username displayName avatarUrl')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  return {
    expenses: expenses.map((e) => ({
      id: e._id.toString(),
      groupId: e.groupId?._id ? e.groupId._id.toString() : e.groupId.toString(),
      groupName: e.groupId?.name || '',
      title: e.title,
      totalAmount: e.totalAmount,
      myShare: shareByExpense.get(e._id.toString()) || 0,
      status: e.status,
      createdBy: e.createdBy ? toPublicUser(e.createdBy) : null,
      createdAt: e.createdAt,
    })),
    pagination: buildPagination({ page, limit, totalItems }),
  };
}
