/**
 * Client-side preview calculator mirroring the server's deterministic
 * integer-paise Largest Remainder Method. Server remains authoritative on save.
 */
export function allocateByWeightsPreview(totalAmount, weights) {
  if (!Number.isInteger(totalAmount) || weights.length === 0) {
    return weights.map(() => 0);
  }
  if (totalAmount === 0) return weights.map(() => 0);

  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (weightSum <= 0) return weights.map(() => 0);

  const sign = totalAmount < 0 ? -1 : 1;
  const absTotal = Math.abs(totalAmount);

  const raw = weights.map((w, index) => {
    const exact = (absTotal * w) / weightSum;
    const floored = Math.floor(exact);
    return { index, floored, remainder: exact - floored };
  });

  const flooredSum = raw.reduce((s, r) => s + r.floored, 0);
  const leftover = absTotal - flooredSum;

  const sorted = [...raw].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-12) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  const result = raw.map((r) => r.floored);
  for (let i = 0; i < leftover; i += 1) {
    result[sorted[i].index] += 1;
  }
  return result.map((v) => (v === 0 ? 0 : v * sign));
}

export function previewItemShares(item) {
  const quantity = Number(item.quantity) || 0;
  const unitPricePaise = Math.round((Number(item.unitPriceRupees) || 0) * 100);
  const baseAmount = Math.round(quantity * unitPricePaise);
  const participants = item.participants || [];

  if (quantity <= 0 || unitPricePaise < 0 || participants.length === 0) {
    return { baseAmount, shares: [], error: null };
  }

  let baseShares = [];
  let error = null;

  if (item.splitType === 'equal') {
    baseShares = allocateByWeightsPreview(
      baseAmount,
      participants.map(() => 1)
    );
  } else if (item.splitType === 'percentage') {
    const pcts = participants.map((p) => Number(p.value) || 0);
    const total = pcts.reduce((a, b) => a + b, 0);
    if (Math.abs(total - 100) > 1e-6) {
      error = `Percentages must total 100% (currently ${total.toFixed(2)}%)`;
      baseShares = participants.map(() => 0);
    } else {
      baseShares = allocateByWeightsPreview(
        baseAmount,
        pcts.map((v) => Math.round(v * 10000))
      );
    }
  } else if (item.splitType === 'shares') {
    const weights = participants.map((p) => Number(p.value) || 0);
    if (weights.some((w) => w <= 0)) {
      error = 'All share weights must be greater than 0';
      baseShares = participants.map(() => 0);
    } else {
      baseShares = allocateByWeightsPreview(baseAmount, weights);
    }
  } else if (item.splitType === 'custom') {
    const customPaise = participants.map((p) => Math.round((Number(p.valueRupees) || 0) * 100));
    const sum = customPaise.reduce((a, b) => a + b, 0);
    if (sum !== baseAmount) {
      error = `Custom amounts must equal ₹${(baseAmount / 100).toFixed(2)} (currently ₹${(sum / 100).toFixed(2)})`;
    }
    baseShares = customPaise;
  } else if (item.splitType === 'assigned') {
    if (participants.length !== 1) {
      error = 'Assigned split requires exactly one participant';
      baseShares = participants.map(() => 0);
    } else {
      baseShares = [baseAmount];
    }
  }

  return {
    baseAmount,
    error,
    shares: participants.map((p, idx) => ({
      userId: p.userId,
      baseShare: baseShares[idx] || 0,
    })),
  };
}

export function previewExpenseTotals(items) {
  const itemPreviews = items.map((it) => previewItemShares(it));
  const subtotal = itemPreviews.reduce((s, p) => s + p.baseAmount, 0);
  const totalAmount = subtotal;

  const memberTotals = new Map();
  itemPreviews.forEach((prev) => {
    prev.shares.forEach((s) => {
      memberTotals.set(s.userId, (memberTotals.get(s.userId) || 0) + s.baseShare);
    });
  });

  const participantTotals = Array.from(memberTotals.keys()).map((uid) => ({
    userId: uid,
    estimatedShare: memberTotals.get(uid) || 0,
  }));

  return {
    subtotal,
    adjustmentTotal: 0,
    totalAmount,
    itemPreviews,
    participantTotals,
  };
}
