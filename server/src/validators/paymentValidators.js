import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const createPaymentSchema = z
  .object({
    payerType: z.enum(['user', 'external']),
    paidBy: z.string().regex(objectIdRegex, 'Invalid paidBy userId').optional(),
    externalPayer: z
      .object({
        name: z.string().trim().min(1, 'External payer name is required').max(100),
        reference: z.string().trim().max(100).optional().default(''),
      })
      .optional(),
    paidTo: z.object({
      type: z.enum(['vendor', 'group_member']),
      vendorName: z.string().trim().max(120).optional(),
      memberId: z.string().regex(objectIdRegex, 'Invalid recipient memberId').optional(),
    }),
    amount: z.coerce.number().int('Amount must be integer paise').min(1, 'Amount must be positive'),
  })
  .superRefine((data, ctx) => {
    if (data.payerType === 'user' && !data.paidBy) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidBy'],
        message: 'paidBy is required when payerType is user',
      });
    }
    if (data.payerType === 'external' && (!data.externalPayer || !data.externalPayer.name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['externalPayer', 'name'],
        message: 'External payer name is required when payerType is external',
      });
    }
    if (data.paidTo.type === 'vendor' && !data.paidTo.vendorName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidTo', 'vendorName'],
        message: 'vendorName is required when paidTo.type is vendor',
      });
    }
    if (data.paidTo.type === 'group_member' && !data.paidTo.memberId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidTo', 'memberId'],
        message: 'memberId is required when paidTo.type is group_member',
      });
    }
    if (
      data.payerType === 'user' &&
      data.paidTo.type === 'group_member' &&
      data.paidBy &&
      data.paidTo.memberId &&
      data.paidBy === data.paidTo.memberId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidTo', 'memberId'],
        message: 'Payer and recipient cannot be the same user',
      });
    }
  });

export const paymentDecisionSchema = z.object({
  decision: z.enum(['accept', 'decline']),
});

export const pendingApprovalsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  groupId: z.string().regex(objectIdRegex).optional(),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().max(300).optional().default('Reversed by authorized user'),
});
