import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const createSettlementSchema = z
  .object({
    paidBy: z.object({
      type: z.enum(['user', 'external']),
      userId: z.string().regex(objectIdRegex, 'Invalid paidBy.userId').optional(),
      externalName: z.string().trim().max(100).optional(),
    }),
    paidTo: z.string().regex(objectIdRegex, 'Invalid paidTo userId'),
    amount: z.coerce.number().int('Amount must be integer paise').min(1, 'Amount must be positive'),
    allocations: z
      .array(
        z.object({
          memberId: z.string().regex(objectIdRegex, 'Invalid allocation memberId'),
          amount: z.coerce.number().int('Allocation amount must be integer paise').min(1),
        })
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.paidBy.type === 'user' && !data.paidBy.userId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidBy', 'userId'],
        message: 'paidBy.userId is required when paidBy.type is user',
      });
    }
    if (data.paidBy.type === 'external' && !data.paidBy.externalName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidBy', 'externalName'],
        message: 'paidBy.externalName is required when paidBy.type is external',
      });
    }
    if (
      data.paidBy.type === 'user' &&
      data.paidBy.userId &&
      data.paidBy.userId === data.paidTo
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidTo'],
        message: 'Payer and recipient cannot be the same user',
      });
    }
    if (data.paidBy.type === 'external' && (!data.allocations || data.allocations.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allocations'],
        message: 'allocations are required for external settlements',
      });
    }
  });

export const listSettlementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  status: z.enum(['pending', 'completed', 'rejected', 'cancelled', 'reversed']).optional(),
});

export const reverseSettlementSchema = z.object({
  reason: z.string().trim().max(300).optional().default('Reversed by authorized member'),
});

export const userExpensesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});
