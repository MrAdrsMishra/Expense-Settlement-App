import mongoose from 'mongoose';
import { GroupMember } from '../models/GroupMember.js';
import { Expense } from '../models/Expense.js';
import { ExpenseItem } from '../models/ExpenseItem.js';
import { ExpenseShare } from '../models/ExpenseShare.js';
import { ExpensePayment } from '../models/ExpensePayment.js';
import { PaymentApproval } from '../models/PaymentApproval.js';
import { Settlement } from '../models/Settlement.js';
import { toPublicUser } from '../models/User.js';
import {
  cacheKeys,
  getCached,
  getManyCached,
  setCached,
} from './cacheService.js';

/**
 * Pure computation of a group's financial state from already-fetched records.
 * Keeps single-group and batch computations strictly identical without duplication.
 */
function buildGroupFinancialStateFromRecords({
  groupId,
  members,
  expenses,
  activeItems,
  shares,
  payments,
  settlements,
}) {
  const activeExpenseIds = new Set(
    expenses.filter((e) => e.status === 'active').map((e) => e._id.toString())
  );
  const activeItemIds = new Set(activeItems.map((item) => item._id.toString()));

  const ledgerMap = new Map();
  const ensureMemberLedger = (userIdStr, memberDoc = null) => {
    if (!ledgerMap.has(userIdStr)) {
      const userObj =
        memberDoc?.userId && memberDoc.userId._id
          ? toPublicUser(memberDoc.userId)
          : { id: userIdStr, username: 'unknown', displayName: 'Unknown', avatarUrl: '' };

      ledgerMap.set(userIdStr, {
        userId: userIdStr,
        user: userObj,
        membershipStatus: memberDoc?.status || 'removed',
        role: memberDoc?.role || 'member',
        confirmedSharesOwed: 0,
        verifiedFundingCredited: 0,
        completedSettlementsCleared: 0,
        completedSettlementsReceived: 0,
        netBalance: 0,
        pendingFundingCredited: 0,
        pendingSettlementsCleared: 0,
        pendingSettlementsReceived: 0,
      });
    }
    return ledgerMap.get(userIdStr);
  };

  for (const m of members) {
    if (m.userId) {
      const uid = m.userId._id ? m.userId._id.toString() : m.userId.toString();
      ensureMemberLedger(uid, m);
    }
  }

  for (const share of shares) {
    if (
      !activeExpenseIds.has(share.expenseId.toString()) ||
      !activeItemIds.has(share.expenseItemId.toString())
    ) {
      continue;
    }
    const entry = ensureMemberLedger(share.userId.toString());
    entry.confirmedSharesOwed += share.finalShare;
  }

  const verifiedVendorByExpense = new Map();
  let pendingPaymentCount = 0;
  let pendingPaymentsAmount = 0;
  let totalVerifiedVendorFunding = 0;
  let externalVendorFunding = 0;
  let externalMemberReceipts = 0;

  for (const payment of payments) {
    const expIdStr = payment.expenseId.toString();

    if (payment.status === 'pending_approval') {
      pendingPaymentCount += 1;
      pendingPaymentsAmount += payment.amount;
      if (payment.payerType === 'user' && payment.paidBy) {
        const entry = ensureMemberLedger(payment.paidBy.toString());
        entry.pendingFundingCredited += payment.amount;
      }
      continue;
    }

    if (payment.status !== 'verified') {
      continue;
    }

    if (payment.paidTo?.type === 'vendor') {
      verifiedVendorByExpense.set(
        expIdStr,
        (verifiedVendorByExpense.get(expIdStr) || 0) + payment.amount
      );
      totalVerifiedVendorFunding += payment.amount;

      if (payment.payerType === 'user' && payment.paidBy) {
        const payerEntry = ensureMemberLedger(payment.paidBy.toString());
        payerEntry.verifiedFundingCredited += payment.amount;
      } else if (payment.payerType === 'external') {
        externalVendorFunding += payment.amount;
      }
    } else if (payment.paidTo?.type === 'group_member' && payment.paidTo.memberId) {
      const recipientId = payment.paidTo.memberId.toString();
      const recipientEntry = ensureMemberLedger(recipientId);
      recipientEntry.verifiedFundingCredited -= payment.amount;

      if (payment.payerType === 'user' && payment.paidBy) {
        const payerEntry = ensureMemberLedger(payment.paidBy.toString());
        payerEntry.verifiedFundingCredited += payment.amount;
      } else if (payment.payerType === 'external') {
        externalMemberReceipts += payment.amount;
      }
    }
  }

  let pendingSettlementCount = 0;
  let pendingSettlementsAmount = 0;
  let completedSettlementsAmount = 0;
  let externalSettlementFunding = 0;

  for (const settlement of settlements) {
    if (settlement.status === 'pending') {
      pendingSettlementCount += 1;
      pendingSettlementsAmount += settlement.amount;

      if (settlement.paidTo) {
        const recEntry = ensureMemberLedger(settlement.paidTo.toString());
        recEntry.pendingSettlementsReceived += settlement.amount;
      }
      for (const alloc of settlement.allocations || []) {
        const allocEntry = ensureMemberLedger(alloc.memberId.toString());
        allocEntry.pendingSettlementsCleared += alloc.amount;
      }
      continue;
    }

    if (settlement.status !== 'completed') {
      continue;
    }

    completedSettlementsAmount += settlement.amount;

    if (settlement.paidTo) {
      const recEntry = ensureMemberLedger(settlement.paidTo.toString());
      recEntry.completedSettlementsReceived += settlement.amount;
    }

    for (const alloc of settlement.allocations || []) {
      const allocEntry = ensureMemberLedger(alloc.memberId.toString());
      allocEntry.completedSettlementsCleared += alloc.amount;
    }

    if (settlement.paidBy?.type === 'external') {
      externalSettlementFunding += settlement.amount;
    }
  }

  const balances = [];
  for (const entry of ledgerMap.values()) {
    entry.netBalance =
      entry.verifiedFundingCredited -
      entry.confirmedSharesOwed +
      entry.completedSettlementsCleared -
      entry.completedSettlementsReceived;
    balances.push(entry);
  }

  let unresolvedCorrectionAmount = 0;
  for (const exp of expenses) {
    const verifiedForExp = verifiedVendorByExpense.get(exp._id.toString()) || 0;
    const permittedTotal = exp.status === 'active' ? exp.totalAmount : 0;
    if (verifiedForExp > permittedTotal) {
      unresolvedCorrectionAmount += verifiedForExp - permittedTotal;
    }
  }

  const activeExpenses = expenses.filter((e) => e.status === 'active');
  const totalExpensesAmount = activeExpenses.reduce((sum, e) => sum + e.totalAmount, 0);
  const hasFinancialActivity =
    expenses.length > 0 || payments.length > 0 || settlements.length > 0;
  const allBalancesZero = balances.every((b) => b.netBalance === 0);
  const externalReceivable =
    externalVendorFunding + externalMemberReceipts + externalSettlementFunding;

  const isSettled =
    hasFinancialActivity &&
    allBalancesZero &&
    pendingPaymentCount === 0 &&
    pendingSettlementCount === 0 &&
    unresolvedCorrectionAmount === 0 &&
    externalReceivable === 0;

  return {
    groupId: groupId.toString(),
    status: isSettled ? 'settled' : 'active',
    hasFinancialActivity,
    balances,
    totals: {
      expenseCount: activeExpenses.length,
      totalExpensesAmount,
      totalVerifiedVendorFunding,
      pendingPaymentCount,
      pendingPaymentsAmount,
      pendingSettlementCount,
      pendingSettlementsAmount,
      completedSettlementsAmount,
      unresolvedCorrectionAmount,
      externalReceivable,
    },
  };
}

/**
 * Computes authoritative balances, pending totals, external obligations,
 * unresolved corrections, and Active/Settled status for a single group.
 * Uses Redis read-through cache only outside transactions (when options.session is omitted).
 */
export async function computeGroupFinancialState(groupId, options = {}) {
  const { session } = options;
  const gidStr = groupId.toString();

  if (!session) {
    const cached = await getCached(cacheKeys.groupState(gidStr));
    if (cached) return cached;
  }

  const gId = new mongoose.Types.ObjectId(groupId);
  const q = (query) => (session ? query.session(session) : query);

  const [members, expenses, activeItems, shares, payments, settlements] = await Promise.all([
    q(GroupMember.find({ groupId: gId }).populate('userId', 'username displayName avatarUrl').lean()),
    q(Expense.find({ groupId: gId }).lean()),
    q(ExpenseItem.find({ groupId: gId, status: 'active' }).select('_id expenseId').lean()),
    q(ExpenseShare.find({ groupId: gId }).lean()),
    q(ExpensePayment.find({ groupId: gId }).lean()),
    q(Settlement.find({ groupId: gId }).lean()),
  ]);

  const state = buildGroupFinancialStateFromRecords({
    groupId: gidStr,
    members,
    expenses,
    activeItems,
    shares,
    payments,
    settlements,
  });

  if (!session) {
    await setCached(cacheKeys.groupState(gidStr), state);
  }

  return state;
}

/**
 * Batched group financial state calculation across multiple groups using
 * Redis mGet + 6 bulk $in queries (eliminates N+1 queries on group listings & user balances).
 *
 * @param {Array<string|mongoose.Types.ObjectId>} groupIds
 * @returns {Promise<Map<string, any>>} Map of groupIdString -> financial state
 */
export async function computeGroupsFinancialStates(groupIds) {
  const uniqueIds = Array.from(new Set(groupIds.map((id) => id.toString())));
  const resultMap = new Map();
  if (uniqueIds.length === 0) return resultMap;

  const keys = uniqueIds.map((gid) => cacheKeys.groupState(gid));
  const cachedValues = await getManyCached(keys);

  const missingIds = [];
  uniqueIds.forEach((gid, idx) => {
    if (cachedValues[idx]) {
      resultMap.set(gid, cachedValues[idx]);
    } else {
      missingIds.push(gid);
    }
  });

  if (missingIds.length === 0) {
    return resultMap;
  }

  const missingObjIds = missingIds.map((id) => new mongoose.Types.ObjectId(id));

  const [members, expenses, activeItems, shares, payments, settlements] = await Promise.all([
    GroupMember.find({ groupId: { $in: missingObjIds } })
      .populate('userId', 'username displayName avatarUrl')
      .lean(),
    Expense.find({ groupId: { $in: missingObjIds } }).lean(),
    ExpenseItem.find({ groupId: { $in: missingObjIds }, status: 'active' })
      .select('_id expenseId groupId')
      .lean(),
    ExpenseShare.find({ groupId: { $in: missingObjIds } }).lean(),
    ExpensePayment.find({ groupId: { $in: missingObjIds } }).lean(),
    Settlement.find({ groupId: { $in: missingObjIds } }).lean(),
  ]);

  const groupBy = (rows) => {
    const map = new Map();
    for (const r of rows) {
      const gid = r.groupId.toString();
      if (!map.has(gid)) map.set(gid, []);
      map.get(gid).push(r);
    }
    return map;
  };

  const membersMap = groupBy(members);
  const expensesMap = groupBy(expenses);
  const itemsMap = groupBy(activeItems);
  const sharesMap = groupBy(shares);
  const paymentsMap = groupBy(payments);
  const settlementsMap = groupBy(settlements);

  await Promise.all(
    missingIds.map(async (gid) => {
      const state = buildGroupFinancialStateFromRecords({
        groupId: gid,
        members: membersMap.get(gid) || [],
        expenses: expensesMap.get(gid) || [],
        activeItems: itemsMap.get(gid) || [],
        shares: sharesMap.get(gid) || [],
        payments: paymentsMap.get(gid) || [],
        settlements: settlementsMap.get(gid) || [],
      });
      resultMap.set(gid, state);
      await setCached(cacheKeys.groupState(gid), state);
    })
  );

  return resultMap;
}

/**
 * Counts pending approvals specifically awaiting a given user's decision in a group (or across groups).
 */
export async function getUserPendingApprovalCountsByGroup(userId, groupIds) {
  const rows = await PaymentApproval.aggregate([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        decision: 'pending',
        ...(groupIds ? { groupId: { $in: groupIds.map((id) => new mongoose.Types.ObjectId(id)) } } : {}),
      },
    },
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
    {
      $group: {
        _id: '$groupId',
        count: { $sum: 1 },
      },
    },
  ]);

  const map = new Map();
  for (const row of rows) {
    map.set(row._id.toString(), row.count);
  }
  return map;
}
