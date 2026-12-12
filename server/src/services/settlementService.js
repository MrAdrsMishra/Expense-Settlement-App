import mongoose from 'mongoose';
import { Settlement } from '../models/Settlement.js';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { toPublicUser } from '../models/User.js';
import { Errors } from '../utils/errors.js';
import { buildPagination } from '../utils/response.js';
import { requireGroupMembership } from './groupService.js';
import { computeGroupFinancialState } from './balanceService.js';
import { invalidateGroupCaches } from './cacheService.js';

function formatSettlement(s) {
  return {
    id: s._id.toString(),
    groupId: s.groupId?._id ? s.groupId._id.toString() : s.groupId.toString(),
    groupName: s.groupId?.name || undefined,
    paidBy: {
      type: s.paidBy.type,
      user: s.paidBy.userId?._id
        ? toPublicUser(s.paidBy.userId)
        : s.paidBy.userId
          ? { id: s.paidBy.userId.toString() }
          : null,
      externalName: s.paidBy.externalName || '',
    },
    paidTo: s.paidTo?._id ? toPublicUser(s.paidTo) : { id: s.paidTo.toString() },
    amount: s.amount,
    allocations: (s.allocations || []).map((a) => ({
      memberId: a.memberId?._id ? a.memberId._id.toString() : a.memberId.toString(),
      member: a.memberId?._id ? toPublicUser(a.memberId) : null,
      amount: a.amount,
    })),
    status: s.status,
    createdBy: s.createdBy?._id ? toPublicUser(s.createdBy) : null,
    completedAt: s.completedAt,
    cancelledAt: s.cancelledAt,
    reversedAt: s.reversedAt,
    reversalReason: s.reversalReason || '',
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

/**
 * Validates settlement allocations and ensures neither payer nor recipient is over-settled.
 */
async function validateSettlementAgainstBalances({
  groupId,
  paidToId,
  amount,
  allocations,
  session,
}) {
  const allocSum = allocations.reduce((s, a) => s + a.amount, 0);
  if (allocSum !== amount) {
    throw Errors.unprocessable(
      `Settlement allocations total (${allocSum}) must equal settlement amount (${amount})`,
      [{ field: 'allocations', message: 'Allocations must sum to settlement amount' }],
      'ALLOCATION_MISMATCH'
    );
  }

  const seenMembers = new Set();
  for (const a of allocations) {
    const mid = a.memberId.toString();
    if (seenMembers.has(mid)) {
      throw Errors.unprocessable('Duplicate memberId in settlement allocations');
    }
    seenMembers.add(mid);
  }

  const state = await computeGroupFinancialState(groupId, { session });
  const balanceByUser = new Map(state.balances.map((b) => [b.userId, b.netBalance]));

  const recipientBalance = balanceByUser.get(paidToId.toString()) ?? 0;
  if (recipientBalance <= 0) {
    throw Errors.unprocessable(
      'Recipient is not currently owed any money in this group',
      [{ field: 'paidTo', message: 'Recipient has no positive balance to settle' }],
      'OVER_SETTLEMENT'
    );
  }
  if (amount > recipientBalance) {
    throw Errors.unprocessable(
      `Settlement amount (${amount}) exceeds recipient's positive balance (${recipientBalance})`,
      [{ field: 'amount', message: 'Exceeds recipient receivable balance' }],
      'OVER_SETTLEMENT'
    );
  }

  for (const alloc of allocations) {
    const mid = alloc.memberId.toString();
    const memberBalance = balanceByUser.get(mid) ?? 0;
    if (memberBalance >= 0) {
      throw Errors.unprocessable(
        `Member ${mid} does not owe any money in this group`,
        [{ field: 'allocations', message: 'Member has no negative balance to clear' }],
        'OVER_SETTLEMENT'
      );
    }
    const maxClearable = Math.abs(memberBalance);
    if (alloc.amount > maxClearable) {
      throw Errors.unprocessable(
        `Allocation (${alloc.amount}) exceeds member's owed balance (${maxClearable})`,
        [{ field: 'allocations', message: 'Exceeds member owed balance' }],
        'OVER_SETTLEMENT'
      );
    }
  }
}

export async function createSettlement(groupId, actorUserId, payload) {
  await requireGroupMembership(groupId, actorUserId);

  const normalizedAllocations =
    payload.allocations && payload.allocations.length > 0
      ? payload.allocations
      : [{ memberId: payload.paidBy.userId, amount: payload.amount }];

  const session = await mongoose.startSession();
  let createdId;

  try {
    await session.withTransaction(async () => {
      const paidToMember = await GroupMember.findOne({
        groupId,
        userId: payload.paidTo,
      }).session(session);
      if (!paidToMember) {
        throw Errors.unprocessable('Recipient must be a member of this group');
      }

      if (payload.paidBy.type === 'user') {
        const paidByMember = await GroupMember.findOne({
          groupId,
          userId: payload.paidBy.userId,
        }).session(session);
        if (!paidByMember) {
          throw Errors.unprocessable('Payer must be a member of this group');
        }
      }

      for (const a of normalizedAllocations) {
        const allocMember = await GroupMember.findOne({
          groupId,
          userId: a.memberId,
        }).session(session);
        if (!allocMember) {
          throw Errors.unprocessable(`Allocation member ${a.memberId} is not in this group`);
        }
      }

      await validateSettlementAgainstBalances({
        groupId,
        paidToId: payload.paidTo,
        amount: payload.amount,
        allocations: normalizedAllocations,
        session,
      });

      const [settlement] = await Settlement.create(
        [
          {
            groupId,
            paidBy: {
              type: payload.paidBy.type,
              userId: payload.paidBy.type === 'user' ? payload.paidBy.userId : null,
              externalName:
                payload.paidBy.type === 'external'
                  ? payload.paidBy.externalName.trim()
                  : '',
            },
            paidTo: payload.paidTo,
            amount: payload.amount,
            allocations: normalizedAllocations.map((a) => ({
              memberId: new mongoose.Types.ObjectId(a.memberId),
              amount: a.amount,
            })),
            status: 'pending',
            createdBy: actorUserId,
          },
        ],
        { session }
      );
      createdId = settlement._id;

      await Group.updateOne(
        { _id: groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  await invalidateGroupCaches(groupId);
  return getSettlementDetails(createdId.toString(), actorUserId);
}

export async function listGroupSettlements(
  groupId,
  actorUserId,
  { page = 1, limit = 10, status }
) {
  await requireGroupMembership(groupId, actorUserId);

  const filter = { groupId };
  if (status) filter.status = status;

  const [totalItems, settlements] = await Promise.all([
    Settlement.countDocuments(filter),
    Settlement.find(filter)
      .populate('paidBy.userId', 'username displayName avatarUrl')
      .populate('paidTo', 'username displayName avatarUrl')
      .populate('allocations.memberId', 'username displayName avatarUrl')
      .populate('createdBy', 'username displayName avatarUrl')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  return {
    settlements: settlements.map(formatSettlement),
    pagination: buildPagination({ page, limit, totalItems }),
  };
}

export async function getSettlementDetails(settlementId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(settlementId)) {
    throw Errors.badRequest('Invalid settlementId');
  }

  const settlement = await Settlement.findById(settlementId)
    .populate('groupId', 'name')
    .populate('paidBy.userId', 'username displayName avatarUrl')
    .populate('paidTo', 'username displayName avatarUrl')
    .populate('allocations.memberId', 'username displayName avatarUrl')
    .populate('createdBy', 'username displayName avatarUrl')
    .lean();

  if (!settlement) {
    throw Errors.notFound('Settlement not found', 'SETTLEMENT_NOT_FOUND');
  }

  await requireGroupMembership(
    (settlement.groupId?._id || settlement.groupId).toString(),
    actorUserId
  );

  return { settlement: formatSettlement(settlement) };
}

export async function completeSettlement(settlementId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(settlementId)) {
    throw Errors.badRequest('Invalid settlementId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const settlement = await Settlement.findById(settlementId).session(session);
      if (!settlement) {
        throw Errors.notFound('Settlement not found', 'SETTLEMENT_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(
        settlement.groupId.toString(),
        actorUserId,
        { session }
      );

      const isPayer =
        settlement.paidBy?.type === 'user' &&
        settlement.paidBy?.userId?.toString() === actorUserId.toString();
      const isRecipient = settlement.paidTo.toString() === actorUserId.toString();
      const isCreator = settlement.createdBy.toString() === actorUserId.toString();
      if (!isPayer && !isRecipient && !isCreator && membership.role !== 'admin') {
        throw Errors.forbidden('Not authorized to complete this settlement');
      }

      if (settlement.status === 'completed') {
        return; // idempotent
      }
      if (settlement.status !== 'pending') {
        throw Errors.conflict(`Cannot complete settlement in status ${settlement.status}`);
      }

      await validateSettlementAgainstBalances({
        groupId: settlement.groupId,
        paidToId: settlement.paidTo,
        amount: settlement.amount,
        allocations: settlement.allocations,
        session,
      });

      const updated = await Settlement.findOneAndUpdate(
        { _id: settlement._id, status: 'pending' },
        { $set: { status: 'completed', completedAt: new Date() } },
        { new: true, session }
      );

      if (!updated) {
        throw Errors.conflict('Settlement status changed concurrently');
      }

      await Group.updateOne(
        { _id: settlement.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getSettlementDetails(settlementId, actorUserId);
  await invalidateGroupCaches(details.settlement.groupId);
  return details;
}

export async function cancelSettlement(settlementId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(settlementId)) {
    throw Errors.badRequest('Invalid settlementId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const settlement = await Settlement.findById(settlementId).session(session);
      if (!settlement) {
        throw Errors.notFound('Settlement not found', 'SETTLEMENT_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(
        settlement.groupId.toString(),
        actorUserId,
        { session }
      );

      const isPayer =
        settlement.paidBy?.type === 'user' &&
        settlement.paidBy?.userId?.toString() === actorUserId.toString();
      const isRecipient = settlement.paidTo.toString() === actorUserId.toString();
      const isCreator = settlement.createdBy.toString() === actorUserId.toString();
      if (!isPayer && !isRecipient && !isCreator && membership.role !== 'admin') {
        throw Errors.forbidden('Not authorized to cancel this settlement');
      }

      if (settlement.status === 'cancelled') {
        return;
      }
      if (settlement.status !== 'pending') {
        throw Errors.conflict(`Cannot cancel settlement in status ${settlement.status}`);
      }

      settlement.status = 'cancelled';
      settlement.cancelledAt = new Date();
      await settlement.save({ session });

      await Group.updateOne(
        { _id: settlement.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getSettlementDetails(settlementId, actorUserId);
  await invalidateGroupCaches(details.settlement.groupId);
  return details;
}

export async function reverseSettlement(settlementId, actorUserId, reason = '') {
  if (!mongoose.Types.ObjectId.isValid(settlementId)) {
    throw Errors.badRequest('Invalid settlementId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const settlement = await Settlement.findById(settlementId).session(session);
      if (!settlement) {
        throw Errors.notFound('Settlement not found', 'SETTLEMENT_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(
        settlement.groupId.toString(),
        actorUserId,
        { session }
      );

      const isRecipient = settlement.paidTo.toString() === actorUserId.toString();
      const isCreator = settlement.createdBy.toString() === actorUserId.toString();
      if (!isRecipient && !isCreator && membership.role !== 'admin') {
        throw Errors.forbidden('Not authorized to reverse this settlement');
      }

      if (settlement.status !== 'completed') {
        throw Errors.conflict('Only completed settlements can be reversed');
      }

      settlement.status = 'reversed';
      settlement.reversedAt = new Date();
      settlement.reversalReason = reason?.trim() || 'Reversed by authorized member';
      await settlement.save({ session });

      await Group.updateOne(
        { _id: settlement.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getSettlementDetails(settlementId, actorUserId);
  await invalidateGroupCaches(details.settlement.groupId);
  return details;
}
