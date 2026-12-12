import mongoose from 'mongoose';
import { Expense } from '../models/Expense.js';
import { ExpenseItem } from '../models/ExpenseItem.js';
import { ExpensePayment } from '../models/ExpensePayment.js';
import { PaymentApproval } from '../models/PaymentApproval.js';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { toPublicUser } from '../models/User.js';
import { Errors } from '../utils/errors.js';
import { buildPagination } from '../utils/response.js';
import { requireGroupMembership } from './groupService.js';
import { invalidateGroupCaches } from './cacheService.js';

function formatPayment(p) {
  return {
    id: p._id.toString(),
    expenseId: p.expenseId?._id ? p.expenseId._id.toString() : p.expenseId.toString(),
    expenseTitle: p.expenseId?.title || undefined,
    groupId: p.groupId?._id ? p.groupId._id.toString() : p.groupId.toString(),
    groupName: p.groupId?.name || undefined,
    payerType: p.payerType,
    paidBy: p.paidBy?._id ? toPublicUser(p.paidBy) : p.paidBy ? { id: p.paidBy.toString() } : null,
    externalPayer: p.externalPayer,
    paidTo: {
      type: p.paidTo.type,
      vendorName: p.paidTo.vendorName || '',
      member: p.paidTo.memberId?._id
        ? toPublicUser(p.paidTo.memberId)
        : p.paidTo.memberId
          ? { id: p.paidTo.memberId.toString() }
          : null,
    },
    amount: p.amount,
    status: p.status,
    approvalVersion: p.approvalVersion,
    verifiedAt: p.verifiedAt,
    verifiedBy: p.verifiedBy?._id
      ? toPublicUser(p.verifiedBy)
      : p.verifiedBy
        ? { id: p.verifiedBy.toString() }
        : null,
    declinedAt: p.declinedAt,
    declinedBy: p.declinedBy?._id
      ? toPublicUser(p.declinedBy)
      : p.declinedBy
        ? { id: p.declinedBy.toString() }
        : null,
    reversedAt: p.reversedAt,
    reversalReason: p.reversalReason || '',
    createdBy: p.createdBy?._id ? toPublicUser(p.createdBy) : null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

/**
 * Filters active expense participant IDs to exclude the payment creator and payer
 * when other participants exist, so a user cannot accept or decline their own payment.
 */
export function filterApproverIds(participantIds, { createdBy, payerType, paidBy }) {
  const unique = Array.from(new Set(participantIds.map((id) => id.toString())));
  const creatorStr = createdBy ? createdBy.toString() : null;
  const payerStr = payerType === 'user' && paidBy ? paidBy.toString() : null;

  const others = unique.filter((id) => id !== creatorStr && id !== payerStr);
  if (others.length > 0) return others;

  const nonCreators = unique.filter((id) => id !== creatorStr);
  if (nonCreators.length > 0) return nonCreators;

  return unique;
}

async function getRequiredApproverIds(expenseId, paymentContext, session) {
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
  return filterApproverIds(participantIds, paymentContext);
}

async function assertFundingCap({ expense, paidToType, amount, excludePaymentId = null, session }) {
  const match = {
    expenseId: expense._id,
    status: 'verified',
    'paidTo.type': paidToType,
  };
  if (excludePaymentId) {
    match._id = { $ne: excludePaymentId };
  }

  const verifiedPayments = await ExpensePayment.find(match).select('amount').session(session).lean();
  const existingVerified = verifiedPayments.reduce((s, p) => s + p.amount, 0);

  if (existingVerified + amount > expense.totalAmount) {
    throw Errors.unprocessable(
      `Payment amount (${amount}) plus verified funding (${existingVerified}) exceeds expense total (${expense.totalAmount})`,
      [{ field: 'amount', message: 'Exceeds permitted expense total' }],
      'EXCEEDS_EXPENSE_TOTAL'
    );
  }
}

export async function createPayment(expenseId, actorUserId, payload) {
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw Errors.badRequest('Invalid expenseId');
  }

  const session = await mongoose.startSession();
  let createdPaymentId;

  try {
    await session.withTransaction(async () => {
      const expense = await Expense.findById(expenseId).session(session);
      if (!expense) {
        throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
      }
      if (expense.status !== 'active') {
        throw Errors.unprocessable('Cannot record a payment for a voided expense');
      }

      await requireGroupMembership(expense.groupId.toString(), actorUserId, { session });

      if (payload.payerType === 'user') {
        const payerMember = await GroupMember.findOne({
          groupId: expense.groupId,
          userId: payload.paidBy,
          status: 'active',
        }).session(session);
        if (!payerMember) {
          throw Errors.unprocessable('Payer must be an active member of this group');
        }
      }

      if (payload.paidTo.type === 'group_member') {
        const recMember = await GroupMember.findOne({
          groupId: expense.groupId,
          userId: payload.paidTo.memberId,
        }).session(session);
        if (!recMember) {
          throw Errors.unprocessable('Recipient must be a member of this group');
        }
      }

      const requiredApproverIds = await getRequiredApproverIds(
        expense._id,
        {
          createdBy: actorUserId,
          payerType: payload.payerType,
          paidBy: payload.paidBy,
        },
        session
      );
      if (requiredApproverIds.length === 0) {
        throw Errors.unprocessable('Expense has no active participants to approve this payment');
      }

      await assertFundingCap({
        expense,
        paidToType: payload.paidTo.type,
        amount: payload.amount,
        session,
      });

      const [payment] = await ExpensePayment.create(
        [
          {
            expenseId: expense._id,
            groupId: expense.groupId,
            payerType: payload.payerType,
            paidBy: payload.payerType === 'user' ? payload.paidBy : null,
            externalPayer:
              payload.payerType === 'external'
                ? {
                    name: payload.externalPayer.name.trim(),
                    reference: payload.externalPayer.reference?.trim() || '',
                  }
                : { name: '', reference: '' },
            paidTo: {
              type: payload.paidTo.type,
              vendorName:
                payload.paidTo.type === 'vendor' ? payload.paidTo.vendorName.trim() : '',
              memberId:
                payload.paidTo.type === 'group_member' ? payload.paidTo.memberId : null,
            },
            amount: payload.amount,
            status: 'pending_approval',
            approvalVersion: 1,
            createdBy: actorUserId,
          },
        ],
        { session }
      );
      createdPaymentId = payment._id;

      const approvalDocs = requiredApproverIds.map((uid) => ({
        paymentId: payment._id,
        expenseId: expense._id,
        groupId: expense.groupId,
        userId: new mongoose.Types.ObjectId(uid),
        decision: 'pending',
        approvalVersion: 1,
        decidedAt: null,
      }));
      await PaymentApproval.insertMany(approvalDocs, { session });

      await Group.updateOne(
        { _id: expense.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getPaymentApprovals(createdPaymentId.toString(), actorUserId);
  await invalidateGroupCaches(details.payment.groupId);
  return details;
}

export async function listExpensePayments(expenseId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw Errors.badRequest('Invalid expenseId');
  }

  const expense = await Expense.findById(expenseId).lean();
  if (!expense) {
    throw Errors.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
  }

  await requireGroupMembership(expense.groupId.toString(), actorUserId);

  const payments = await ExpensePayment.find({ expenseId })
    .populate('paidBy', 'username displayName avatarUrl')
    .populate('paidTo.memberId', 'username displayName avatarUrl')
    .populate('verifiedBy', 'username displayName avatarUrl')
    .populate('declinedBy', 'username displayName avatarUrl')
    .populate('createdBy', 'username displayName avatarUrl')
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  const paymentIds = payments.map((p) => p._id);
  const approvals = await PaymentApproval.find({ paymentId: { $in: paymentIds } })
    .populate('userId', 'username displayName avatarUrl')
    .lean();

  const approvalsByKey = new Map();
  for (const a of approvals) {
    const key = `${a.paymentId.toString()}:${a.approvalVersion}`;
    if (!approvalsByKey.has(key)) approvalsByKey.set(key, []);
    approvalsByKey.get(key).push({
      userId: a.userId?._id ? a.userId._id.toString() : a.userId.toString(),
      user: a.userId?._id ? toPublicUser(a.userId) : null,
      decision: a.decision,
      decidedAt: a.decidedAt,
    });
  }

  return {
    payments: payments.map((p) => {
      const key = `${p._id.toString()}:${p.approvalVersion}`;
      const currentApprovals = approvalsByKey.get(key) || [];
      return {
        ...formatPayment(p),
        approvals: currentApprovals,
        approvalSummary: {
          total: currentApprovals.length,
          accepted: currentApprovals.filter((a) => a.decision === 'accepted').length,
          pending: currentApprovals.filter((a) => a.decision === 'pending').length,
          declined: currentApprovals.filter((a) => a.decision === 'declined').length,
        },
      };
    }),
  };
}

export async function getPaymentApprovals(paymentId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw Errors.badRequest('Invalid paymentId');
  }

  const payment = await ExpensePayment.findById(paymentId)
    .populate('expenseId', 'title totalAmount status')
    .populate('groupId', 'name')
    .populate('paidBy', 'username displayName avatarUrl')
    .populate('paidTo.memberId', 'username displayName avatarUrl')
    .populate('verifiedBy', 'username displayName avatarUrl')
    .populate('declinedBy', 'username displayName avatarUrl')
    .populate('createdBy', 'username displayName avatarUrl')
    .lean();

  if (!payment) {
    throw Errors.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
  }

  await requireGroupMembership(
    (payment.groupId?._id || payment.groupId).toString(),
    actorUserId
  );

  const approvals = await PaymentApproval.find({
    paymentId: payment._id,
    approvalVersion: payment.approvalVersion,
  })
    .populate('userId', 'username displayName avatarUrl')
    .sort({ createdAt: 1 })
    .lean();

  const formattedApprovals = approvals.map((a) => ({
    userId: a.userId?._id ? a.userId._id.toString() : a.userId.toString(),
    user: a.userId?._id ? toPublicUser(a.userId) : null,
    decision: a.decision,
    approvalVersion: a.approvalVersion,
    decidedAt: a.decidedAt,
  }));

  const myApproval = formattedApprovals.find(
    (a) => a.userId === actorUserId.toString()
  );

  return {
    payment: formatPayment(payment),
    approvals: formattedApprovals,
    myDecision: myApproval ? myApproval.decision : null,
    canDecide:
      payment.status === 'pending_approval' &&
      Boolean(myApproval),
    approvalSummary: {
      total: formattedApprovals.length,
      accepted: formattedApprovals.filter((a) => a.decision === 'accepted').length,
      pending: formattedApprovals.filter((a) => a.decision === 'pending').length,
      declined: formattedApprovals.filter((a) => a.decision === 'declined').length,
    },
  };
}

export async function listPendingApprovalsForUser(actorUserId, { page = 1, limit = 10, groupId }) {
  const match = {
    userId: new mongoose.Types.ObjectId(actorUserId),
    decision: 'pending',
  };
  if (groupId) {
    match.groupId = new mongoose.Types.ObjectId(groupId);
  }

  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: 'expensepayments',
        localField: 'paymentId',
        foreignField: '_id',
        as: 'payment',
      },
    },
    { $unwind: '$payment' },
    {
      $match: {
        'payment.status': 'pending_approval',
        $expr: { $eq: ['$approvalVersion', '$payment.approvalVersion'] },
      },
    },
    { $sort: { 'payment.createdAt': -1, _id: -1 } },
  ];

  const recentThreshold = new Date(Date.now() - 12000);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);

  const userApprovalPaymentIds = await PaymentApproval.distinct('paymentId', {
    userId: actorObjId,
    ...(groupId ? { groupId: new mongoose.Types.ObjectId(groupId) } : {}),
  });

  const membershipGroupFilter = groupId ? { groupId: new mongoose.Types.ObjectId(groupId) } : {};

  const [allMatches, recentPaymentDocs, myWaitingDocs] = await Promise.all([
    PaymentApproval.aggregate(pipeline),
    ExpensePayment.find({
      ...membershipGroupFilter,
      status: 'verified',
      verifiedAt: { $gte: recentThreshold },
      $or: [
        { createdBy: actorObjId },
        { paidBy: actorObjId },
        { _id: { $in: userApprovalPaymentIds } },
      ],
    })
      .select('_id')
      .sort({ verifiedAt: -1, _id: -1 })
      .limit(5)
      .lean(),
    ExpensePayment.find({
      ...membershipGroupFilter,
      status: 'pending_approval',
      $or: [{ createdBy: actorObjId }, { paidBy: actorObjId }],
    })
      .select('_id')
      .sort({ createdAt: -1, _id: -1 })
      .limit(10)
      .lean(),
  ]);

  const totalItems = allMatches.length;
  const paged = allMatches.slice((page - 1) * limit, page * limit);

  const pendingPaymentIdSet = new Set(allMatches.map((r) => r.payment._id.toString()));
  const paymentIds = paged.map((r) => r.payment._id);
  const recentPaymentIds = recentPaymentDocs.map((r) => r._id);
  const waitingIds = myWaitingDocs
    .map((r) => r._id)
    .filter((id) => !pendingPaymentIdSet.has(id.toString()));

  const [detailedPayments, recentlyAccepted, myWaitingPayments] = await Promise.all([
    Promise.all(paymentIds.map((pid) => getPaymentApprovals(pid.toString(), actorUserId))),
    Promise.all(recentPaymentIds.map((pid) => getPaymentApprovals(pid.toString(), actorUserId))),
    Promise.all(waitingIds.map((pid) => getPaymentApprovals(pid.toString(), actorUserId))),
  ]);

  return {
    pendingApprovals: detailedPayments,
    myWaitingPayments,
    recentlyAccepted,
    pagination: buildPagination({ page, limit, totalItems }),
  };
}

export async function submitPaymentDecision(paymentId, actorUserId, decisionInput) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw Errors.badRequest('Invalid paymentId');
  }

  const mappedDecision = decisionInput === 'accept' ? 'accepted' : 'declined';
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const payment = await ExpensePayment.findById(paymentId).session(session);
      if (!payment) {
        throw Errors.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
      }

      await requireGroupMembership(payment.groupId.toString(), actorUserId, { session });

      const approval = await PaymentApproval.findOne({
        paymentId: payment._id,
        approvalVersion: payment.approvalVersion,
        userId: actorUserId,
      }).session(session);

      if (!approval) {
        const isCreator = payment.createdBy.toString() === actorUserId.toString();
        const isPayer =
          payment.payerType === 'user' &&
          payment.paidBy?.toString() === actorUserId.toString();
        if (isCreator || isPayer) {
          throw Errors.forbidden(
            'You cannot accept or decline a payment you recorded or paid',
            'CANNOT_APPROVE_OWN_PAYMENT'
          );
        }
        throw Errors.forbidden(
          'Only required expense participants can approve or decline this payment',
          'NOT_REQUIRED_APPROVER'
        );
      }

      // Idempotent if the exact same decision was already recorded by this user
      if (approval.decision === mappedDecision) {
        return;
      }

      if (payment.status !== 'pending_approval') {
        throw Errors.conflict(
          `Payment is already ${payment.status} and cannot be updated`,
          [],
          'PAYMENT_ALREADY_FINALIZED'
        );
      }

      approval.decision = mappedDecision;
      approval.decidedAt = new Date();
      await approval.save({ session });

      if (mappedDecision === 'declined') {
        const updated = await ExpensePayment.findOneAndUpdate(
          {
            _id: payment._id,
            status: 'pending_approval',
            approvalVersion: payment.approvalVersion,
          },
          {
            $set: {
              status: 'declined',
              declinedAt: new Date(),
              declinedBy: actorUserId,
            },
          },
          { new: true, session }
        );
        if (!updated) {
          throw Errors.conflict(
            'Payment status changed concurrently',
            [],
            'PAYMENT_ALREADY_FINALIZED'
          );
        }
      } else {
        const acceptedCount = await PaymentApproval.countDocuments({
          paymentId: payment._id,
          approvalVersion: payment.approvalVersion,
          decision: 'accepted',
        }).session(session);

        if (acceptedCount >= 1) {
          const expense = await Expense.findById(payment.expenseId).session(session);
          if (!expense || expense.status !== 'active') {
            throw Errors.unprocessable('Associated expense is no longer active');
          }

          await assertFundingCap({
            expense,
            paidToType: payment.paidTo.type,
            amount: payment.amount,
            excludePaymentId: payment._id,
            session,
          });

          // Atomic conditional status transition prevents concurrent double verification
          const updated = await ExpensePayment.findOneAndUpdate(
            {
              _id: payment._id,
              status: 'pending_approval',
              approvalVersion: payment.approvalVersion,
            },
            {
              $set: {
                status: 'verified',
                verifiedAt: new Date(),
                verifiedBy: actorUserId,
              },
            },
            { new: true, session }
          );
          if (!updated) {
            throw Errors.conflict(
              'Payment status changed concurrently',
              [],
              'PAYMENT_ALREADY_FINALIZED'
            );
          }
        }
      }

      await Group.updateOne(
        { _id: payment.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getPaymentApprovals(paymentId, actorUserId);
  await invalidateGroupCaches(details.payment.groupId);
  return details;
}

export async function cancelPayment(paymentId, actorUserId) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw Errors.badRequest('Invalid paymentId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const payment = await ExpensePayment.findById(paymentId).session(session);
      if (!payment) {
        throw Errors.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(payment.groupId.toString(), actorUserId, {
        session,
      });
      const isCreator = payment.createdBy.toString() === actorUserId.toString();
      if (!isCreator && membership.role !== 'admin') {
        throw Errors.forbidden('Only the payment creator or group admin can cancel this payment');
      }

      if (payment.status !== 'pending_approval') {
        throw Errors.conflict(`Cannot cancel a payment with status ${payment.status}`);
      }

      payment.status = 'cancelled';
      await payment.save({ session });

      await Group.updateOne(
        { _id: payment.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getPaymentApprovals(paymentId, actorUserId);
  await invalidateGroupCaches(details.payment.groupId);
  return details;
}

export async function reversePayment(paymentId, actorUserId, reason = '') {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw Errors.badRequest('Invalid paymentId');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const payment = await ExpensePayment.findById(paymentId).session(session);
      if (!payment) {
        throw Errors.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
      }

      const { membership } = await requireGroupMembership(payment.groupId.toString(), actorUserId, {
        session,
      });
      const isCreator = payment.createdBy.toString() === actorUserId.toString();
      if (!isCreator && membership.role !== 'admin') {
        throw Errors.forbidden('Only the payment creator or group admin can reverse this payment');
      }

      if (payment.status !== 'verified') {
        throw Errors.conflict('Only verified payments can be reversed');
      }

      payment.status = 'reversed';
      payment.reversedAt = new Date();
      payment.reversalReason = reason?.trim() || 'Reversed by authorized user';
      await payment.save({ session });

      await Group.updateOne(
        { _id: payment.groupId },
        { $set: { updatedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const details = await getPaymentApprovals(paymentId, actorUserId);
  await invalidateGroupCaches(details.payment.groupId);
  return details;
}
