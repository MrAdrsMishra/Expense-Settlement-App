import mongoose from 'mongoose';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { User, toPublicUser } from '../models/User.js';
import { Errors } from '../utils/errors.js';
import { buildPagination } from '../utils/response.js';
import {
  computeGroupFinancialState,
  computeGroupsFinancialStates,
  getUserPendingApprovalCountsByGroup,
} from './balanceService.js';
import {
  cacheKeys,
  getCached,
  setCached,
  invalidateGroupCaches,
} from './cacheService.js';

/**
 * Verifies the user is an active member of the group (and optionally admin).
 */
export async function requireGroupMembership(groupId, userId, { requireAdmin = false, session = null } = {}) {
  if (!mongoose.Types.ObjectId.isValid(groupId)) {
    throw Errors.badRequest('Invalid groupId', [{ field: 'groupId', message: 'Invalid group identifier' }]);
  }

  const groupQuery = Group.findById(groupId);
  if (session) groupQuery.session(session);
  const group = await groupQuery;
  if (!group) {
    throw Errors.notFound('Group not found', 'GROUP_NOT_FOUND');
  }

  const memberQuery = GroupMember.findOne({
    groupId,
    userId,
    status: 'active',
  });
  if (session) memberQuery.session(session);
  const membership = await memberQuery;

  if (!membership) {
    throw Errors.forbidden('You are not an active member of this group', 'NOT_GROUP_MEMBER');
  }

  if (requireAdmin && membership.role !== 'admin') {
    throw Errors.forbidden('Only group admins can perform this action', 'ADMIN_REQUIRED');
  }

  return { group, membership };
}

export async function createGroup({ name, description, memberUsernames = [], memberIds = [] }, creator) {
  const session = await mongoose.startSession();
  let createdGroupId;

  try {
    await session.withTransaction(async () => {
      const [group] = await Group.create(
        [
          {
            name: name.trim(),
            description: description?.trim() || '',
            createdBy: creator._id,
            currency: 'INR',
          },
        ],
        { session }
      );
      createdGroupId = group._id;

      const memberDocs = [
        {
          groupId: group._id,
          userId: creator._id,
          role: 'admin',
          status: 'active',
          joinedAt: new Date(),
        },
      ];

      const seenUserIds = new Set([creator._id.toString()]);

      if (memberUsernames.length > 0 || memberIds.length > 0) {
        const normalizedUsernames = memberUsernames.map((u) => u.trim().toLowerCase());
        const users = await User.find({
          $or: [
            ...(normalizedUsernames.length > 0 ? [{ username: { $in: normalizedUsernames } }] : []),
            ...(memberIds.length > 0 ? [{ _id: { $in: memberIds } }] : []),
          ],
        }).session(session);

        const foundUsernames = new Set(users.map((u) => u.username));
        const missingUsernames = normalizedUsernames.filter((u) => !foundUsernames.has(u));
        if (missingUsernames.length > 0) {
          throw Errors.notFound(`Users not found: ${missingUsernames.join(', ')}`, 'USER_NOT_FOUND');
        }

        const foundIds = new Set(users.map((u) => u._id.toString()));
        const missingIds = memberIds.filter((id) => !foundIds.has(id));
        if (missingIds.length > 0) {
          throw Errors.notFound(`Users not found: ${missingIds.join(', ')}`, 'USER_NOT_FOUND');
        }

        for (const u of users) {
          const uid = u._id.toString();
          if (!seenUserIds.has(uid)) {
            seenUserIds.add(uid);
            memberDocs.push({
              groupId: group._id,
              userId: u._id,
              role: 'member',
              status: 'active',
              joinedAt: new Date(),
            });
          }
        }
      }

      await GroupMember.insertMany(memberDocs, { session });
    });
  } finally {
    await session.endSession();
  }

  await invalidateGroupCaches(createdGroupId.toString());

  return getGroupDetails(createdGroupId.toString(), creator._id);
}

export async function listUserGroups(userId, { status, page = 1, limit = 10, search = '' }) {
  const memberships = await GroupMember.find({
    userId,
    status: 'active',
  })
    .select('groupId role')
    .lean();

  if (memberships.length === 0) {
    return {
      groups: [],
      pagination: buildPagination({ page, limit, totalItems: 0 }),
    };
  }

  const roleByGroupId = new Map(
    memberships.map((m) => [m.groupId.toString(), m.role])
  );
  const groupIds = memberships.map((m) => m.groupId);

  const filter = { _id: { $in: groupIds } };
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ name: regex }, { description: regex }];
  }

  const candidateGroups = await Group.find(filter)
    .sort({ updatedAt: -1, _id: -1 })
    .lean();

  const candidateGroupIds = candidateGroups.map((g) => g._id);
  const [statesMap, pendingCountsByGroup, activeCounts] = await Promise.all([
    computeGroupsFinancialStates(candidateGroupIds),
    getUserPendingApprovalCountsByGroup(userId, candidateGroupIds),
    GroupMember.aggregate([
      { $match: { groupId: { $in: candidateGroupIds }, status: 'active' } },
      { $group: { _id: '$groupId', count: { $sum: 1 } } },
    ]),
  ]);

  const memberCountByGroup = new Map(
    activeCounts.map((row) => [row._id.toString(), row.count])
  );

  const enrichedGroups = candidateGroups.map((g) => {
    const gid = g._id.toString();
    const state = statesMap.get(gid);
    const myEntry = state.balances.find((b) => b.userId === userId.toString());

    return {
      id: gid,
      name: g.name,
      description: g.description || '',
      currency: g.currency,
      status: state.status,
      memberCount: memberCountByGroup.get(gid) || 0,
      myRole: roleByGroupId.get(gid) || 'member',
      myBalance: myEntry ? myEntry.netBalance : 0,
      pendingApprovalCount: pendingCountsByGroup.get(gid) || 0,
      pendingPaymentCount: state.totals.pendingPaymentCount,
      pendingSettlementCount: state.totals.pendingSettlementCount,
      totalExpensesAmount: state.totals.totalExpensesAmount,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    };
  });

  const filtered = status
    ? enrichedGroups.filter((g) => g.status === status)
    : enrichedGroups;

  const totalItems = filtered.length;
  const startIdx = (page - 1) * limit;
  const paginated = filtered.slice(startIdx, startIdx + limit);

  return {
    groups: paginated,
    pagination: buildPagination({ page, limit, totalItems }),
  };
}

export async function getUserGroupsSummary(userId) {
  const cacheKey = cacheKeys.userGroupsSummary(userId.toString());
  const cached = await getCached(cacheKey);
  if (cached) return cached;

  const { groups } = await listUserGroups(userId, { page: 1, limit: 10000 });

  let activeCount = 0;
  let settledCount = 0;
  let totalOwedToMe = 0;
  let totalIOwe = 0;
  let pendingApprovalCount = 0;

  for (const g of groups) {
    if (g.status === 'settled') settledCount += 1;
    else activeCount += 1;

    if (g.myBalance > 0) totalOwedToMe += g.myBalance;
    else if (g.myBalance < 0) totalIOwe += Math.abs(g.myBalance);

    pendingApprovalCount += g.pendingApprovalCount;
  }

  const summary = {
    activeCount,
    settledCount,
    totalCount: groups.length,
    totalOwedToMe,
    totalIOwe,
    netBalance: totalOwedToMe - totalIOwe,
    pendingApprovalCount,
  };

  await setCached(cacheKey, summary);
  return summary;
}

export async function getGroupDetails(groupId, userId) {
  const { group, membership } = await requireGroupMembership(groupId, userId);

  const [members, financialState, pendingCountsByGroup] = await Promise.all([
    GroupMember.find({ groupId })
      .populate('userId', 'username displayName avatarUrl')
      .sort({ joinedAt: 1 })
      .lean(),
    computeGroupFinancialState(groupId),
    getUserPendingApprovalCountsByGroup(userId, [group._id]),
  ]);

  const activeMembers = members
    .filter((m) => m.status === 'active' && m.userId)
    .map((m) => ({
      id: m.userId._id.toString(),
      user: toPublicUser(m.userId),
      role: m.role,
      status: m.status,
      joinedAt: m.joinedAt,
    }));

  const myEntry = financialState.balances.find((b) => b.userId === userId.toString());

  return {
    group: {
      id: group._id.toString(),
      name: group.name,
      description: group.description || '',
      currency: group.currency,
      createdBy: group.createdBy.toString(),
      status: financialState.status,
      memberCount: activeMembers.length,
      myRole: membership.role,
      myBalance: myEntry ? myEntry.netBalance : 0,
      pendingApprovalCount: pendingCountsByGroup.get(group._id.toString()) || 0,
      totals: financialState.totals,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
    },
    members: activeMembers,
    balances: financialState.balances,
  };
}

export async function updateGroup(groupId, userId, updates) {
  const { group } = await requireGroupMembership(groupId, userId, { requireAdmin: true });

  if (updates.name !== undefined) {
    group.name = updates.name.trim();
  }
  if (updates.description !== undefined) {
    group.description = updates.description.trim();
  }
  await group.save();
  await invalidateGroupCaches(groupId);

  return getGroupDetails(groupId, userId);
}

export async function listGroupMembers(groupId, userId) {
  await requireGroupMembership(groupId, userId);

  const members = await GroupMember.find({ groupId })
    .populate('userId', 'username displayName avatarUrl')
    .sort({ status: 1, joinedAt: 1 })
    .lean();

  return members
    .filter((m) => m.userId)
    .map((m) => ({
      id: m.userId._id.toString(),
      user: toPublicUser(m.userId),
      role: m.role,
      status: m.status,
      joinedAt: m.joinedAt,
      removedAt: m.removedAt,
    }));
}

export async function addGroupMember(groupId, actorUserId, { userId, username, role = 'member' }) {
  await requireGroupMembership(groupId, actorUserId, { requireAdmin: true });

  const targetUser = userId
    ? await User.findById(userId)
    : await User.findOne({ username: username.trim().toLowerCase() });

  if (!targetUser) {
    throw Errors.notFound('Target user not found', 'USER_NOT_FOUND');
  }

  const existing = await GroupMember.findOne({ groupId, userId: targetUser._id });
  if (existing) {
    if (existing.status === 'active') {
      throw Errors.conflict('User is already an active member of this group', [], 'ALREADY_MEMBER');
    }
    existing.status = 'active';
    existing.role = role;
    existing.removedAt = null;
    existing.joinedAt = new Date();
    await existing.save();
  } else {
    await GroupMember.create({
      groupId,
      userId: targetUser._id,
      role,
      status: 'active',
      joinedAt: new Date(),
    });
  }

  await Group.updateOne({ _id: groupId }, { $set: { updatedAt: new Date() } });
  await invalidateGroupCaches(groupId, [targetUser._id]);

  return {
    member: {
      id: targetUser._id.toString(),
      user: toPublicUser(targetUser),
      role,
      status: 'active',
    },
  };
}

export async function removeGroupMember(groupId, actorUserId, targetUserId) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw Errors.badRequest('Invalid userId');
  }

  const { membership: actorMembership } = await requireGroupMembership(groupId, actorUserId);

  const isSelf = actorUserId.toString() === targetUserId.toString();
  if (!isSelf && actorMembership.role !== 'admin') {
    throw Errors.forbidden('Only group admins can remove other members', 'ADMIN_REQUIRED');
  }

  const targetMembership = await GroupMember.findOne({
    groupId,
    userId: targetUserId,
    status: 'active',
  });
  if (!targetMembership) {
    throw Errors.notFound('Active group member not found', 'MEMBER_NOT_FOUND');
  }

  const financialState = await computeGroupFinancialState(groupId);
  const memberBalance = financialState.balances.find(
    (b) => b.userId === targetUserId.toString()
  );
  if (memberBalance && memberBalance.netBalance < 0) {
    throw Errors.unprocessable(
      'Member cannot leave or be removed until their owed balance in this group is paid and verified',
      [{ field: 'userId', message: 'Owed group expenses must be settled before leaving' }],
      'UNPAID_BALANCE_CANNOT_LEAVE'
    );
  }

  if (targetMembership.role === 'admin') {
    const otherAdminsCount = await GroupMember.countDocuments({
      groupId,
      status: 'active',
      role: 'admin',
      userId: { $ne: targetUserId },
    });
    const otherActiveMembersCount = await GroupMember.countDocuments({
      groupId,
      status: 'active',
      userId: { $ne: targetUserId },
    });
    if (otherAdminsCount === 0 && otherActiveMembersCount > 0) {
      throw Errors.unprocessable(
        'Cannot remove the only admin while other active members remain',
        [],
        'LAST_ADMIN'
      );
    }
  }

  targetMembership.status = 'removed';
  targetMembership.removedAt = new Date();
  await targetMembership.save();

  await Group.updateOne({ _id: groupId }, { $set: { updatedAt: new Date() } });
  await invalidateGroupCaches(groupId, [targetUserId]);

  return {
    removedUserId: targetUserId.toString(),
    status: 'removed',
  };
}
