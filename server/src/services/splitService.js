import { Errors } from '../utils/errors.js';

/**
 * Deterministically distributes an integer paise amount across weights using
 * the largest remainder (Hamilton) method so the sum always equals totalAmount.
 * Supports positive, zero, and negative integer totalAmount.
 *
 * @param {number} totalAmount - Integer paise (signed)
 * @param {number[]} weights - Non-negative numeric weights (at least one > 0 when totalAmount !== 0)
 * @returns {number[]} Integer paise allocations summing strictly to totalAmount
 */
export function allocateByWeights(totalAmount, weights) {
  if (!Number.isInteger(totalAmount)) {
    throw Errors.unprocessable('Allocation amount must be an integer in paise');
  }
  if (!Array.isArray(weights) || weights.length === 0) {
    throw Errors.unprocessable('At least one allocation target is required');
  }
  if (totalAmount === 0) {
    return weights.map(() => 0);
  }

  const sanitizedWeights = weights.map((w) => {
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw Errors.unprocessable('Allocation weights must be non-negative finite numbers');
    }
    return w;
  });

  const weightSum = sanitizedWeights.reduce((acc, w) => acc + w, 0);
  if (weightSum <= 0) {
    throw Errors.unprocessable('Total allocation weight must be greater than zero');
  }

  const sign = totalAmount < 0 ? -1 : 1;
  const absTotal = Math.abs(totalAmount);

  const raw = sanitizedWeights.map((w, index) => {
    const exact = (absTotal * w) / weightSum;
    const floored = Math.floor(exact);
    return {
      index,
      floored,
      remainder: exact - floored,
    };
  });

  const flooredSum = raw.reduce((acc, item) => acc + item.floored, 0);
  let leftover = absTotal - flooredSum;

  const sortedForRemainder = [...raw].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-12) {
      return b.remainder - a.remainder;
    }
    return a.index - b.index;
  });

  const allocations = new Array(weights.length).fill(0);
  for (const entry of raw) {
    allocations[entry.index] = entry.floored;
  }
  for (let i = 0; i < leftover; i += 1) {
    allocations[sortedForRemainder[i].index] += 1;
  }

  return allocations.map((val) => (val === 0 ? 0 : val * sign));
}

/**
 * Calculates baseAmount and per-participant integer baseShare allocations for one item.
 *
 * @param {object} item
 * @param {string} item.name
 * @param {number} item.quantity
 * @param {number} item.unitPrice - Integer paise
 * @param {'equal'|'percentage'|'shares'|'custom'|'assigned'} item.splitType
 * @param {Array<{ userId: any, value?: number }>} item.participants
 * @param {Set<string>} [activeMemberIds] - Optional set of active group member IDs
 */
export function calculateItemBaseShares(item, activeMemberIds = null) {
  const { name, quantity, unitPrice, splitType, participants } = item;

  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    throw Errors.unprocessable(`Item "${name || 'Unnamed'}" quantity must be positive`);
  }
  if (!Number.isInteger(unitPrice) || unitPrice < 0) {
    throw Errors.unprocessable(`Item "${name || 'Unnamed'}" unitPrice must be a non-negative integer (paise)`);
  }

  const rawBaseAmount = quantity * unitPrice;
  const baseAmount = Math.round(rawBaseAmount);
  if (Math.abs(rawBaseAmount - baseAmount) > 1e-6) {
    throw Errors.unprocessable(`Item "${name || 'Unnamed'}" quantity * unitPrice must yield whole paise`);
  }

  if (!Array.isArray(participants) || participants.length === 0) {
    throw Errors.unprocessable(`Item "${name || 'Unnamed'}" must have at least one participant`);
  }

  const seenIds = new Set();
  for (const p of participants) {
    const uid = p.userId?.toString();
    if (!uid) {
      throw Errors.unprocessable(`Item "${name || 'Unnamed'}" contains an invalid participant`);
    }
    if (seenIds.has(uid)) {
      throw Errors.unprocessable(`Item "${name || 'Unnamed'}" contains duplicate participant ${uid}`);
    }
    if (activeMemberIds && !activeMemberIds.has(uid)) {
      throw Errors.unprocessable(`Participant ${uid} is not an active member of this group`);
    }
    seenIds.add(uid);
  }

  let baseShares;

  switch (splitType) {
    case 'equal': {
      baseShares = allocateByWeights(
        baseAmount,
        participants.map(() => 1)
      );
      break;
    }
    case 'percentage': {
      const pcts = participants.map((p) => Number(p.value));
      if (pcts.some((v) => !Number.isFinite(v) || v < 0)) {
        throw Errors.unprocessable(`Item "${name || 'Unnamed'}" percentages must be non-negative`);
      }
      const totalPct = pcts.reduce((acc, v) => acc + v, 0);
      if (Math.abs(totalPct - 100) > 1e-6) {
        throw Errors.unprocessable(
          `Item "${name || 'Unnamed'}" percentage split must total 100 (got ${totalPct})`
        );
      }
      // Scale percentages to avoid floating-point drift during remainder calculation
      const scaledWeights = pcts.map((v) => Math.round(v * 10000));
      baseShares = allocateByWeights(baseAmount, scaledWeights);
      break;
    }
    case 'shares': {
      const shares = participants.map((p) => Number(p.value));
      if (shares.some((v) => !Number.isFinite(v) || v <= 0)) {
        throw Errors.unprocessable(`Item "${name || 'Unnamed'}" share weights must be positive`);
      }
      baseShares = allocateByWeights(baseAmount, shares);
      break;
    }
    case 'custom': {
      const amounts = participants.map((p) => Number(p.value));
      if (amounts.some((v) => !Number.isInteger(v) || v < 0)) {
        throw Errors.unprocessable(
          `Item "${name || 'Unnamed'}" custom amounts must be non-negative integers (paise)`
        );
      }
      const totalCustom = amounts.reduce((acc, v) => acc + v, 0);
      if (totalCustom !== baseAmount) {
        throw Errors.unprocessable(
          `Item "${name || 'Unnamed'}" custom split total (${totalCustom}) must equal item amount (${baseAmount})`
        );
      }
      baseShares = amounts;
      break;
    }
    case 'assigned': {
      if (participants.length !== 1) {
        throw Errors.unprocessable(
          `Item "${name || 'Unnamed'}" assigned split must have exactly one participant`
        );
      }
      baseShares = [baseAmount];
      break;
    }
    default:
      throw Errors.unprocessable(`Unsupported splitType "${splitType}"`);
  }

  return {
    baseAmount,
    participantShares: participants.map((p, idx) => ({
      userId: p.userId.toString(),
      value: p.value ?? 0,
      baseShare: baseShares[idx],
    })),
  };
}

/**
 * Computes full item shares, expense adjustments, and final participant shares.
 * Ensures:
 * - sum(item.baseShares) === item.baseAmount
 * - sum(item.finalShares) === item.baseAmount + itemAdjustment
 * - sum(all active item finalShares) === expense.totalAmount
 *
 * @param {{ items: Array, adjustments?: Array, activeMemberIds?: Set<string> }} params
 */
export function calculateExpenseBreakdown({ items, adjustments = [], activeMemberIds = null }) {
  if (!Array.isArray(items)) {
    throw Errors.unprocessable('Items must be an array');
  }

  const computedItems = items.map((item, idx) => {
    const isVoided = item.status === 'voided';
    if (isVoided) {
      return {
        index: idx,
        id: item._id?.toString() || item.id || null,
        status: 'voided',
        baseAmount: item.baseAmount || 0,
        adjustmentAmount: 0,
        participantShares: [],
      };
    }

    const { baseAmount, participantShares } = calculateItemBaseShares(item, activeMemberIds);
    return {
      index: idx,
      id: item._id?.toString() || item.id || null,
      status: 'active',
      baseAmount,
      adjustmentAmount: 0,
      participantShares,
    };
  });

  const activeItems = computedItems.filter((item) => item.status === 'active');
  const subtotal = activeItems.reduce((acc, item) => acc + item.baseAmount, 0);

  const normalizedAdjustments = [];
  const itemAdjustmentTotals = new Map(activeItems.map((item) => [item.index, 0]));

  for (const adj of adjustments || []) {
    const {
      type,
      calculationType,
      value,
      allocationMode = 'proportional',
      customAllocations = [],
    } = adj;

    if (!['tax', 'discount', 'service_charge'].includes(type)) {
      throw Errors.unprocessable(`Invalid adjustment type "${type}"`);
    }
    if (!['fixed', 'percentage'].includes(calculationType)) {
      throw Errors.unprocessable(`Invalid adjustment calculationType "${calculationType}"`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw Errors.unprocessable('Adjustment value must be a non-negative number');
    }

    let unsignedAmount;
    if (calculationType === 'fixed') {
      if (!Number.isInteger(value)) {
        throw Errors.unprocessable('Fixed adjustment value must be an integer in paise');
      }
      unsignedAmount = value;
    } else {
      unsignedAmount = Math.round((subtotal * value) / 100);
    }

    const signedAmount = type === 'discount' ? -unsignedAmount : unsignedAmount;
    const normalizedSignedAmount = signedAmount === 0 ? 0 : signedAmount;

    if (activeItems.length > 0 && normalizedSignedAmount !== 0) {
      let itemAmounts;
      if (allocationMode === 'proportional') {
        const weights =
          subtotal > 0
            ? activeItems.map((item) => item.baseAmount)
            : activeItems.map(() => 1);
        itemAmounts = allocateByWeights(normalizedSignedAmount, weights);
      } else if (allocationMode === 'equal') {
        itemAmounts = allocateByWeights(
          normalizedSignedAmount,
          activeItems.map(() => 1)
        );
      } else if (allocationMode === 'custom') {
        const allocationByKey = new Map();
        for (const entry of customAllocations) {
          if (!Number.isInteger(entry.amount)) {
            throw Errors.unprocessable('Custom adjustment allocation amounts must be integer paise');
          }
          const key = entry.expenseItemId?.toString() ?? String(entry.itemIndex);
          allocationByKey.set(key, entry.amount);
        }

        itemAmounts = activeItems.map((item) => {
          const byId = item.id ? allocationByKey.get(item.id) : undefined;
          const byIdx = allocationByKey.get(String(item.index));
          return byId ?? byIdx ?? 0;
        });

        const customSum = itemAmounts.reduce((acc, a) => acc + a, 0);
        if (Math.abs(customSum) !== Math.abs(normalizedSignedAmount) || customSum !== normalizedSignedAmount) {
          // Also allow caller to specify positive magnitudes for discount custom allocations if they match unsignedAmount
          if (type === 'discount' && customSum === unsignedAmount) {
            itemAmounts = itemAmounts.map((a) => (a === 0 ? 0 : -a));
          } else {
            throw Errors.unprocessable(
              `Custom adjustment allocations (${customSum}) must equal adjustment amount (${normalizedSignedAmount})`
            );
          }
        }
      } else {
        throw Errors.unprocessable(`Invalid adjustment allocationMode "${allocationMode}"`);
      }

      activeItems.forEach((item, activeIdx) => {
        const prev = itemAdjustmentTotals.get(item.index) || 0;
        itemAdjustmentTotals.set(item.index, prev + itemAmounts[activeIdx]);
      });
    }

    normalizedAdjustments.push({
      type,
      calculationType,
      value,
      amount: normalizedSignedAmount,
      allocationMode,
      customAllocations,
    });
  }

  const adjustmentTotal = normalizedAdjustments.reduce((acc, adj) => acc + adj.amount, 0);
  const totalAmount = subtotal + adjustmentTotal;

  if (totalAmount < 0) {
    throw Errors.unprocessable('Total discounts cannot exceed expense subtotal plus charges');
  }

  for (const item of activeItems) {
    const itemAdj = itemAdjustmentTotals.get(item.index) || 0;
    item.adjustmentAmount = itemAdj;

    const weights =
      item.baseAmount > 0
        ? item.participantShares.map((p) => p.baseShare)
        : item.participantShares.map(() => 1);
    const participantAdjs = allocateByWeights(itemAdj, weights);

    item.participantShares = item.participantShares.map((p, idx) => {
      const adjustmentShare = participantAdjs[idx];
      return {
        ...p,
        adjustmentShare,
        finalShare: p.baseShare + adjustmentShare,
      };
    });
  }

  return {
    subtotal,
    adjustmentTotal,
    totalAmount,
    adjustments: normalizedAdjustments,
    items: computedItems,
  };
}
