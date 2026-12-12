import { describe, expect, it } from 'vitest';
import {
  allocateByWeights,
  calculateItemBaseShares,
  calculateExpenseBreakdown,
} from '../src/services/splitService.js';

describe('Split Calculation Service (Pure Financial Rules)', () => {
  it('distributes equal split remainders deterministically so sum equals exact paise', () => {
    const result = calculateItemBaseShares({
      name: 'Tea',
      quantity: 1,
      unitPrice: 1000, // ₹10.00 -> 1000 paise among 3 -> 334, 333, 333
      splitType: 'equal',
      participants: [
        { userId: 'u1' },
        { userId: 'u2' },
        { userId: 'u3' },
      ],
    });

    expect(result.baseAmount).toBe(1000);
    const shares = result.participantShares.map((p) => p.baseShare);
    expect(shares).toEqual([334, 333, 333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it('computes percentage split and rejects percentages not summing to 100', () => {
    const ok = calculateItemBaseShares({
      name: 'Cab',
      quantity: 1,
      unitPrice: 10000,
      splitType: 'percentage',
      participants: [
        { userId: 'u1', value: 50 },
        { userId: 'u2', value: 30 },
        { userId: 'u3', value: 20 },
      ],
    });
    expect(ok.participantShares.map((p) => p.baseShare)).toEqual([5000, 3000, 2000]);

    expect(() =>
      calculateItemBaseShares({
        name: 'Cab',
        quantity: 1,
        unitPrice: 10000,
        splitType: 'percentage',
        participants: [
          { userId: 'u1', value: 50 },
          { userId: 'u2', value: 40 },
        ],
      })
    ).toThrow(/total 100/i);
  });

  it('computes shares split and rejects non-positive shares', () => {
    const ok = calculateItemBaseShares({
      name: 'Room',
      quantity: 1,
      unitPrice: 10001,
      splitType: 'shares',
      participants: [
        { userId: 'u1', value: 2 },
        { userId: 'u2', value: 1 },
      ],
    });
    expect(ok.participantShares.map((p) => p.baseShare)).toEqual([6667, 3334]);

    expect(() =>
      calculateItemBaseShares({
        name: 'Room',
        quantity: 1,
        unitPrice: 1000,
        splitType: 'shares',
        participants: [
          { userId: 'u1', value: 0 },
          { userId: 'u2', value: 1 },
        ],
      })
    ).toThrow(/positive/i);
  });

  it('validates custom exact paise sums and assigned single participant', () => {
    const customOk = calculateItemBaseShares({
      name: 'Snacks',
      quantity: 2,
      unitPrice: 2500, // 5000
      splitType: 'custom',
      participants: [
        { userId: 'u1', value: 3200 },
        { userId: 'u2', value: 1800 },
      ],
    });
    expect(customOk.baseAmount).toBe(5000);
    expect(customOk.participantShares.map((p) => p.baseShare)).toEqual([3200, 1800]);

    expect(() =>
      calculateItemBaseShares({
        name: 'Snacks',
        quantity: 1,
        unitPrice: 5000,
        splitType: 'custom',
        participants: [
          { userId: 'u1', value: 3000 },
          { userId: 'u2', value: 1000 },
        ],
      })
    ).toThrow(/must equal item amount/i);

    const assignedOk = calculateItemBaseShares({
      name: 'Dessert',
      quantity: 1,
      unitPrice: 15000,
      splitType: 'assigned',
      participants: [{ userId: 'u3' }],
    });
    expect(assignedOk.participantShares.map((p) => p.baseShare)).toEqual([15000]);

    expect(() =>
      calculateItemBaseShares({
        name: 'Dessert',
        quantity: 1,
        unitPrice: 15000,
        splitType: 'assigned',
        participants: [{ userId: 'u1' }, { userId: 'u2' }],
      })
    ).toThrow(/exactly one participant/i);
  });

  it('allocates tax, service_charge, and discount across items and participants preserving exact totals', () => {
    const breakdown = calculateExpenseBreakdown({
      items: [
        {
          name: 'Pizza',
          quantity: 1,
          unitPrice: 60000,
          splitType: 'equal',
          participants: [{ userId: 'alex' }, { userId: 'rahul' }, { userId: 'sam' }],
        },
        {
          name: 'Coffee',
          quantity: 2,
          unitPrice: 10000,
          splitType: 'equal',
          participants: [{ userId: 'alex' }, { userId: 'rahul' }],
        },
        {
          name: 'Dessert',
          quantity: 1,
          unitPrice: 15000,
          splitType: 'assigned',
          participants: [{ userId: 'sam' }],
        },
      ],
      adjustments: [
        { type: 'tax', calculationType: 'percentage', value: 5, allocationMode: 'proportional' },
        { type: 'service_charge', calculationType: 'fixed', value: 3000, allocationMode: 'equal' },
        { type: 'discount', calculationType: 'fixed', value: 1500, allocationMode: 'proportional' },
      ],
    });

    // subtotal = 60000 + 20000 + 15000 = 95000
    // 5% tax = 4750; service_charge = +3000; discount = -1500 => adjustmentTotal = 6250
    expect(breakdown.subtotal).toBe(95000);
    expect(breakdown.adjustmentTotal).toBe(6250);
    expect(breakdown.totalAmount).toBe(101250);

    let sumFinalShares = 0;
    for (const item of breakdown.items) {
      const itemBaseSum = item.participantShares.reduce((s, p) => s + p.baseShare, 0);
      const itemFinalSum = item.participantShares.reduce((s, p) => s + p.finalShare, 0);
      expect(itemBaseSum).toBe(item.baseAmount);
      expect(itemFinalSum).toBe(item.baseAmount + item.adjustmentAmount);
      sumFinalShares += itemFinalSum;
    }
    expect(sumFinalShares).toBe(breakdown.totalAmount);
  });

  it('handles negative allocations cleanly in allocateByWeights', () => {
    const res = allocateByWeights(-100, [1, 1, 1]);
    expect(res).toEqual([-34, -33, -33]);
    expect(res.reduce((a, b) => a + b, 0)).toBe(-100);
  });
});
