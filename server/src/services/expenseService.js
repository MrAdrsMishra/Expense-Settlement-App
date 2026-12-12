import mongoose from 'mongoose';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { Expense } from '../models/Expense.js';
import { ExpenseItem } from '../models/ExpenseItem.js';
import { ExpenseShare } from '../models/ExpenseShare.js';
import { ExpensePayment } from '../models/ExpensePayment.js';
import { PaymentApproval } from '../models/PaymentApproval.js';
import { toPublicUser } from '../models/User.js';
import { Errors } from '../utils/errors.js';
import { buildPagination } from '../utils/response.js';
import { requireGroupMembership } from './groupService.js';
import { calculateExpenseBreakdown } from './splitService.js';
import { filterApproverIds } from './paymentService.js';
import { invalidateGroupCaches } from './cacheService.js';

async function getActiveMemberIdSet(groupId, session) {
  const members = await GroupMember.find({ groupId, status: 'active' })
    .select('userId')
    .session(session)
    .lean();
  return new Set(members.map((m) => m.userId.toString()));
}

/**
 * Checks whether the actor is permitted to modify an expense or its items
 * (must be active group member AND either expense creator or group admin).
 */
function assertCanModifyExpense(expense, membership, actorUserId) {
  const isCreator = expense.createdBy.toString() === actorUserId.toString();
  const isAdmin = membership.role === 'admin';
  if (!isCreator && !isAdmin) {
    throw Errors.forbidden(
      'Only the expense creator or a group admin can modify this expense',
      'EXPENSE_EDIT_FORBIDDEN'
    );
  }
}

/**
 * Invalidates pending payment approval rounds when material expense details change.
 * Bumps approvalVersion and generates fresh pending approval snapshots for all unique
 * active participants across active items.
 */
export async function invalidatePendingApprovalsForExpense(expenseId, session) {
  const pendingPayments = await ExpensePayment.find({
    expenseId,
    status: 'pending_approval',
  }).session(session);

  if (pendingPayments.length === 0) return;

  const activeItems = await ExpenseItem.find({
    expenseId,
    status: 'active',
  })
    .select('participants.userId')
    .session(session)
    .lean();

  const participantIds = [];
  for (const item of activeItems) {
    for (const p of item.participants || []) {
      participantIds.push(p.userId.toString());
    }
  }

  for (const payment of pendingPayments) {
    const requiredApproverIds = filterApproverIds(participantIds, {
      createdBy: payment.createdBy,
      payerType: payment.payerType,
      paidBy: payment.paidBy,
    });
    if (requiredApproverIds.length === 0) {
      payment.status = 'cancelled';
      await payment.save({ session });
      continue;
    }

    const nextVersion = payment.approvalVersion + 1;
    payment.approvalVersion = nextVersion;
    await payment.save({ session });

    const approvalDocs = requiredApproverIds.map((uid) => ({
      paymentId: payment._id,
      expenseId: payment.expenseId,
      groupId: payment.groupId,
      userId: new mongoose.Types.ObjectId(uid),
      decision: 'pending',
      approvalVersion: nextVersion,
      decidedAt: null,
    }));

    await PaymentApproval.insertMany(approvalDocs, { session });
  }
}

/**
 * Recomputes Expense totals and replaces ExpenseShare documents for all active items.
 */
async function recalculateAndPersistExpense(expense, session) {
  const allItems = await ExpenseItem.find({ expenseId: expense._id }).session(session);
  const activeMemberIds = await getActiveMemberIdSet(expense.groupId, session);

  const breakdown = calculateExpenseBreakdown({
    items: allItems.map((item) => ({
      _id: item._id,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      baseAmount: item.baseAmount,
      splitType: item.splitType,
      participants: item.participants,
      status: item.status,
    })),
    activeMemberIds,
  });

  expense.subtotal = breakdown.subtotal;
  expense.adjustmentTotal = 0;
  expense.totalAmount = breakdown.totalAmount;
  expense.adjustments = [];
  await expense.save({ session });

  await ExpenseShare.deleteMany({ expenseId: expense._id }).session(session);

  const shareDocs = [];
  for (let i = 0; i < allItems.length; i += 1) {
    const itemDoc = allItems[i];
    const computed = breakdown.items[i];

    if (itemDoc.status !== 'active') continue;

    itemDoc.baseAmount = computed.baseAmount;
    await itemDoc.save({ session });

    for (const ps of computed.participantShares) {
      shareDocs.push({
        expenseId: expense._id,
        expenseItemId: itemDoc._id,
        groupId: expense.groupId,
        userId: new mongoose.Types.ObjectId(ps.userId),
        baseShare: ps.baseShare,
        adjustmentShare: ps.adjustmentShare,
        finalShare: ps.finalShare,
      });
    }
  }

  if (shareDocs.length > 0) {
    await ExpenseShare.insertMany(shareDocs, { session });
  }

  await Group.updateOne(
    { _id: expense.groupId },
    { $set: { updatedAt: new Date() } },
    { session }
  );
}

export async function createExpense(groupId, actorUserId, payload) {
  await requireGroupMembership(groupId, actorUserId);

  const session = await mongoose.startSession();
  let createdExpenseId;

  try {
    await session.withTransaction(async () => {
      const activeMemberIds = await getActiveMemberIdSet(groupId, session);
      const breakdown = calculateExpenseBreakdown({
        items: payload.items,
        activeMemberIds,
      });

      const [expense] = await Expense.create(
        [
          {
            groupId,
            title: payload.title.trim(),
            description: payload.description?.trim() || '',
            createdBy: actorUserId,
            currency: 'INR',
            subtotal: breakdown.subtotal,
            adjustmentTotal: 0,
            totalAmount: breakdown.totalAmount,
            adjustments: [],
            status: 'active',
          },
        ],
        { session }
      );
      createdExpenseId = expense._id;

      const itemDocs = payload.items.map((item, idx) => ({
        expenseId: expense._id,
        groupId,
        name: item.name.trim(),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        baseAmount: breakdown.items[idx].baseAmount,
        splitType: item.splitType,
        participants: item.participants.map((p) => ({
          userId: new mongoose.Types.ObjectId(p.userId),
          value: p.value ?? 0,
        })),
        status: 'active',
      }));

      const insertedItems = await ExpenseItem.insertMany(itemDocs, { session });

      const shareDocs = [];
      const approverSet = new Set();
      insertedItems.forEach((itemDoc, idx) => {
        for (const ps of breakdown.items[idx].participantShares) {
          approverSet.add(ps.userId);
          shareDocs.push({
            expenseId: expense._id,
            expenseItemId: itemDoc._id,
            groupId,
            userId: new mongoose.Types.ObjectId(ps.userId),
            baseShare: ps.baseShare,
            adjustmentShare: 0,
            finalShare: ps.baseShare,
          });
        }
      });

      if (shareDocs.length > 0) {
        await ExpenseShare.insertMany(shareDocs, { session });
      }

      // Capture initial payments made during expense creation
      const initialPayments = payload.payments || [];
      if (initialPayments.length > 0) {
        const requiredApproverIds = Array.from(approverSet);
        if (requiredApproverIds.length === 0) {
          throw Errors.unprocessable('Expense has no active participants to approve payments');
        }

        let vendorPaymentTotal = 0;
        let memberPaymentTotal = 0;
        const paymentDocs = [];

        for (const p of initialPayments) {
          if (p.payerType === 'user' && !activeMemberIds.has(p.paidBy.toString())) {
            throw Errors.unprocessable('Payment payer must be an active member of this group');
          }
          if (p.paidTo.type === 'group_member') {
            const recMember = await GroupMember.findOne({
              groupId,
              userId: p.paidTo.memberId,
            }).session(session);
            if (!recMember) {
              throw Errors.unprocessable('Payment recipient must be a member of this group');
            }
            memberPaymentTotal += p.amount;
          } else {
            vendorPaymentTotal += p.amount;
          }

          paymentDocs.push({
            expenseId: expense._id,
            groupId,
            payerType: p.payerType,
            paidBy: p.payerType === 'user' ? p.paidBy : null,
            externalPayer:
              p.payerType === 'external'
                ? {
                    name: p.externalPayer.name.trim(),
                    reference: p.externalPayer.reference?.trim() || '',
                  }
                : { name: '', reference: '' },
            paidTo: {
              type: p.paidTo.type,
              vendorName: p.paidTo.type === 'vendor' ? p.paidTo.vendorName.trim() : '',
              memberId: p.paidTo.type === 'group_member' ? p.paidTo.memberId : null,
            },
            amount: p.amount,
            status: 'pending_approval',
            approvalVersion: 1,
            createdBy: actorUserId,
          });
        }

        if (vendorPaymentTotal > expense.totalAmount) {
          throw Errors.unprocessable(
            `Initial vendor payments (${vendorPaymentTotal}) exceed expense total (${expense.totalAmount})`,
            [{ field: 'payments', message: 'Vendor payments exceed expense total' }],
            'EXCEEDS_EXPENSE_TOTAL'
          );
        }
        if (memberPaymentTotal > expense.totalAmount) {
          throw Errors.unprocessable(
            `Initial group member payments (${memberPaymentTotal}) exceed expense total (${expense.totalAmount})`,
            [{ field: 'payments', message: 'Member payments exceed expense total' }],
            'EXCEEDS_EXPENSE_TOTAL'
          );
        }

        const insertedPayments = await ExpensePayment.insertMany(paymentDocs, { session });
        const approvalDocs = [];
        const rawParticipantIds = Array.from(approverSet);
        for (const payDoc of insertedPayments) {
          const paymentApprovers = filterApproverIds(rawParticipantIds, {
            createdBy: payDoc.createdBy,
            payerType: payDoc.payerType,
            paidBy: payDoc.paidBy,
          });
          for (const uid of paymentApprovers) {
            approvalDocs.push({
              paymentId: payDoc._id,
              expenseId: expense._id,
              groupId,
              userId: new mongoose.Types.ObjectId(uid),
              decision: 'pending',
              approvalVersion: 1,
              decidedAt: null,
            });
          }
        }
        if (approvalDocs.length > 0) {
          await PaymentApproval.insertMany(approvalDocs, { session });
        }
      }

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
  return getExpenseDetails(createdExpenseId.toString(), actorUserId);
}

export async function listGroupExpenses(groupId, actorUserId, { page = 1, limit = 10, status, search = '' }) {
  await requireGroupMembership(groupId, actorUserId);

  const filter = { groupId };
  if (status) filter.status = status;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ title: regex }, { description: regex }];
  }

  const [totalItems, expenses] = await Promise.all([
    Expense.countDocuments(filter),
    Expense.find(filter)
      .populate('createdBy', 'username displayName avatarUrl')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  const expenseIds = expenses.map((e) => e._id);
  const [itemCounts, paymentStats] = await Promise.all([
    ExpenseItem.aggregate([
      { $match: { expenseId: { $in: expenseIds }, status: 'active' } },
      { $group: { _id: '$expenseId', count: { $sum: 1 } } },
    ]),
    ExpensePayment.aggregate([
      { $match: { expenseId: { $in: expenseIds } } },
      {
        $group: {
          _id: { expenseId: '$expenseId', status: '$status', paidToType: '$paidTo.type' },
          totalAmount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const itemCountMap = new Map(itemCounts.map((r) => [r._id.toString(), r.count]));
  const paymentSummaryMap = new Map();
  for (const stat of paymentStats) {
    const eid = stat._id.expenseId.toString();
    if (!paymentSummaryMap.has(eid)) {
      paymentSummaryMap.set(eid, {
        verifiedVendorAmount: 0,
        pendingAmount: 0,
        pendingCount: 0,
      });
    }
    const entry = paymentSummaryMap.get(eid);
    if (stat._id.status === 'verified' && stat._id.paidToType === 'vendor') {
      entry.verifiedVendorAmount += stat.totalAmount;
    } else if (stat._id.status === 'pending_approval') {
      entry.pendingAmount += stat.totalAmount;
      entry.pendingCount += stat.count;
    }
  }

  const formatted = expenses.map((exp) => {
    const eid = exp._id.toString();
    const paySum = paymentSummaryMap.get(eid) || {
      verifiedVendorAmount: 0,
      pendingAmount: 0,
      pendingCount: 0,
    };
    return {
      id: eid,
      groupId: exp.groupId.toString(),
      title: exp.title,
      description: exp.description || '',
      currency: exp.currency,
      subtotal: exp.subtotal,
      adjustmentTotal: exp.adjustmentTotal,
      totalAmount: exp.totalAmount,
      status: exp.status,
      activeItemCount: itemCountMap.get(eid) || 0,
      verifiedVendorAmount: paySum.verifiedVendorAmount,
      pendingPaymentAmount: paySum.pendingAmount,
      pendingPaymentCount: paySum.pendingCount,
      createdBy: exp.createdBy ? toPublicUser(exp.createdBy) : null,
      createdAt: exp.createdAt,
      updatedAt: exp.updatedAt,
    };
  });

  return {
    expenses: formatted,
    pagination: buildPagination({ page, limit, totalItems }),
  };
}

export async function getExpenseDetails(expenseId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw Errors.badRequest('Invalid expenseId');
  }

  const expense = await Expense.findById(expenseId)
    .populate('createdBy', 'username displayName avatarUrl')
    .lean();

  if (!expense) {
    throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
  }

  await requireGroupMembership(expense.groupId.toString(), actorUserId);

  const [items, shares, payments] = await Promise.all([
    ExpenseItem.find({ expenseId })
      .populate('participants.userId', 'username displayName avatarUrl')
      .sort({ createdAt: 1, _id: 1 })
      .lean(),
    ExpenseShare.find({ expenseId })
      .populate('userId', 'username displayName avatarUrl')
      .lean(),
    ExpensePayment.find({ expenseId })
      .populate('paidBy', 'username displayName avatarUrl')
      .populate('paidTo.memberId', 'username displayName avatarUrl')
      .populate('createdBy', 'username displayName avatarUrl')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const sharesByItemId = new Map();
  const userTotalsMap = new Map();

  for (const s of shares) {
    const itemIdStr = s.expenseItemId.toString();
    if (!sharesByItemId.has(itemIdStr)) {
      sharesByItemId.set(itemIdStr, []);
    }
    const userDto = s.userId?._id
      ? toPublicUser(s.userId)
      : { id: s.userId.toString(), username: 'unknown', displayName: 'Unknown' };

    sharesByItemId.get(itemIdStr).push({
      userId: userDto.id,
      user: userDto,
      baseShare: s.baseShare,
      adjustmentShare: s.adjustmentShare,
      finalShare: s.finalShare,
    });

    if (!userTotalsMap.has(userDto.id)) {
      userTotalsMap.set(userDto.id, {
        userId: userDto.id,
        user: userDto,
        baseShare: 0,
        adjustmentShare: 0,
        finalShare: 0,
      });
    }
    const ut = userTotalsMap.get(userDto.id);
    ut.baseShare += s.baseShare;
    ut.adjustmentShare += s.adjustmentShare;
    ut.finalShare += s.finalShare;
  }

  const formattedItems = items.map((item) => ({
    id: item._id.toString(),
    expenseId: item.expenseId.toString(),
    name: item.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    baseAmount: item.baseAmount,
    splitType: item.splitType,
    status: item.status,
    participants: (item.participants || []).map((p) => ({
      userId: p.userId?._id ? p.userId._id.toString() : p.userId.toString(),
      user: p.userId?._id ? toPublicUser(p.userId) : null,
      value: p.value,
    })),
    shares: sharesByItemId.get(item._id.toString()) || [],
  }));

  const verifiedVendorTotal = payments
    .filter((p) => p.status === 'verified' && p.paidTo?.type === 'vendor')
    .reduce((sum, p) => sum + p.amount, 0);

  return {
    expense: {
      id: expense._id.toString(),
      groupId: expense.groupId.toString(),
      title: expense.title,
      description: expense.description || '',
      currency: expense.currency,
      subtotal: expense.subtotal,
      adjustmentTotal: expense.adjustmentTotal,
      totalAmount: expense.totalAmount,
      adjustments: expense.adjustments || [],
      status: expense.status,
      verifiedVendorTotal,
      remainingToFund: Math.max(0, (expense.status === 'active' ? expense.totalAmount : 0) - verifiedVendorTotal),
      createdBy: expense.createdBy ? toPublicUser(expense.createdBy) : null,
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
    },
    items: formattedItems,
    memberShares: Array.from(userTotalsMap.values()),
    payments: payments.map((p) => ({
      id: p._id.toString(),
      payerType: p.payerType,
      paidBy: p.paidBy ? toPublicUser(p.paidBy) : null,
      externalPayer: p.externalPayer,
      paidTo: {
        type: p.paidTo.type,
        vendorName: p.paidTo.vendorName || '',
        member: p.paidTo.memberId ? toPublicUser(p.paidTo.memberId) : null,
      },
      amount: p.amount,
      status: p.status,
      approvalVersion: p.approvalVersion,
      verifiedAt: p.verifiedAt,
      createdBy: p.createdBy ? toPublicUser(p.createdBy) : null,
      createdAt: p.createdAt,
    })),
  };
}

export async function updateExpense(expenseId, actorUserId, payload) {
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw Errors.badRequest('Invalid expenseId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const expense = await Expense.findById(expenseId).session(session);
      if (!expense) {
        throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(
        expense.groupId.toString(),
        actorUserId,
        { session }
      );
      assertCanModifyExpense(expense, membership, actorUserId);

      let materialChange = false;

      if (payload.title !== undefined) {
        if (payload.title.trim() !== expense.title) materialChange = true;
        expense.title = payload.title.trim();
      }
      if (payload.description !== undefined) {
        expense.description = payload.description.trim();
      }

      if (payload.status === 'voided' && expense.status !== 'voided') {
        expense.status = 'voided';
        await ExpenseItem.updateMany(
          { expenseId: expense._id },
          { $set: { status: 'voided' } },
          { session }
        );
        await ExpenseShare.deleteMany({ expenseId: expense._id }).session(session);
        await expense.save({ session });
        await invalidatePendingApprovalsForExpense(expense._id, session);
        await Group.updateOne(
          { _id: expense.groupId },
          { $set: { updatedAt: new Date() } },
          { session }
        );
        return;
      }

      if (expense.status === 'voided') {
        throw Errors.unprocessable('Cannot edit a voided expense');
      }

      await expense.save({ session });

      if (materialChange) {
        await invalidatePendingApprovalsForExpense(expense._id, session);
      }
    });
  } finally {
    await session.endSession();
  }

  const details = await getExpenseDetails(expenseId, actorUserId);
  await invalidateGroupCaches(details.expense.groupId);
  return details;
}

export async function addExpenseItem(expenseId, actorUserId, payload) {
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw Errors.badRequest('Invalid expenseId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const expense = await Expense.findById(expenseId).session(session);
      if (!expense) {
        throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
      }
      if (expense.status === 'voided') {
        throw Errors.unprocessable('Cannot add items to a voided expense');
      }

      const { membership } = await requireGroupMembership(
        expense.groupId.toString(),
        actorUserId,
        { session }
      );
      assertCanModifyExpense(expense, membership, actorUserId);

      await ExpenseItem.create(
        [
          {
            expenseId: expense._id,
            groupId: expense.groupId,
            name: payload.name.trim(),
            quantity: payload.quantity,
            unitPrice: payload.unitPrice,
            baseAmount: Math.round(payload.quantity * payload.unitPrice),
            splitType: payload.splitType,
            participants: payload.participants.map((p) => ({
              userId: new mongoose.Types.ObjectId(p.userId),
              value: p.value ?? 0,
            })),
            status: 'active',
          },
        ],
        { session }
      );

      await recalculateAndPersistExpense(expense, session);
      await invalidatePendingApprovalsForExpense(expense._id, session);
    });
  } finally {
    await session.endSession();
  }

  const details = await getExpenseDetails(expenseId, actorUserId);
  await invalidateGroupCaches(details.expense.groupId);
  return details;
}

export async function updateExpenseItem(expenseId, itemId, actorUserId, payload) {
  if (!mongoose.Types.ObjectId.isValid(expenseId) || !mongoose.Types.ObjectId.isValid(itemId)) {
    throw Errors.badRequest('Invalid expenseId or itemId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const expense = await Expense.findById(expenseId).session(session);
      if (!expense) {
        throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
      }
      if (expense.status === 'voided') {
        throw Errors.unprocessable('Cannot edit items on a voided expense');
      }

      const { membership } = await requireGroupMembership(
        expense.groupId.toString(),
        actorUserId,
        { session }
      );
      assertCanModifyExpense(expense, membership, actorUserId);

      const item = await ExpenseItem.findOne({ _id: itemId, expenseId: expense._id }).session(session);
      if (!item) {
        throw Errors.notFound('Expense item not found', 'ITEM_NOT_FOUND');
      }
      if (item.status === 'voided') {
        throw Errors.unprocessable('Cannot edit a voided expense item');
      }

      if (payload.name !== undefined) item.name = payload.name.trim();
      if (payload.quantity !== undefined) item.quantity = payload.quantity;
      if (payload.unitPrice !== undefined) item.unitPrice = payload.unitPrice;
      if (payload.splitType !== undefined) item.splitType = payload.splitType;
      if (payload.participants !== undefined) {
        item.participants = payload.participants.map((p) => ({
          userId: new mongoose.Types.ObjectId(p.userId),
          value: p.value ?? 0,
        }));
      }
      await item.save({ session });

      await recalculateAndPersistExpense(expense, session);
      await invalidatePendingApprovalsForExpense(expense._id, session);
    });
  } finally {
    await session.endSession();
  }

  const details = await getExpenseDetails(expenseId, actorUserId);
  await invalidateGroupCaches(details.expense.groupId);
  return details;
}

export async function voidExpenseItem(expenseId, itemId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(expenseId) || !mongoose.Types.ObjectId.isValid(itemId)) {
    throw Errors.badRequest('Invalid expenseId or itemId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const expense = await Expense.findById(expenseId).session(session);
      if (!expense) {
        throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(
        expense.groupId.toString(),
        actorUserId,
        { session }
      );
      assertCanModifyExpense(expense, membership, actorUserId);

      const item = await ExpenseItem.findOne({ _id: itemId, expenseId: expense._id }).session(session);
      if (!item) {
        throw Errors.notFound('Expense item not found', 'ITEM_NOT_FOUND');
      }
      if (item.status === 'voided') {
        return; // idempotent void
      }

      item.status = 'voided';
      await item.save({ session });

      await recalculateAndPersistExpense(expense, session);
      await invalidatePendingApprovalsForExpense(expense._id, session);
    });
  } finally {
    await session.endSession();
  }

  const details = await getExpenseDetails(expenseId, actorUserId);
  await invalidateGroupCaches(details.expense.groupId);
  return details;
}
