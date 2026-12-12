import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const itemParticipantSchema = z.object({
  userId: z.string().regex(objectIdRegex, 'Invalid participant userId'),
  value: z.coerce.number().finite().optional().default(0),
});

export const expenseItemInputSchema = z.object({
  name: z.string({ required_error: 'Item name is required' }).trim().min(1).max(120),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  unitPrice: z.coerce.number().int('unitPrice must be integer paise').min(0, 'unitPrice cannot be negative'),
  splitType: z.enum(['equal', 'percentage', 'shares', 'custom', 'assigned']),
  participants: z.array(itemParticipantSchema).min(1, 'At least one participant is required'),
});

export const updateExpenseItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    quantity: z.coerce.number().positive().optional(),
    unitPrice: z.coerce.number().int().min(0).optional(),
    splitType: z.enum(['equal', 'percentage', 'shares', 'custom', 'assigned']).optional(),
    participants: z.array(itemParticipantSchema).min(1).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided',
  });

export const adjustmentInputSchema = z.object({
  type: z.enum(['tax', 'discount', 'service_charge']),
  calculationType: z.enum(['fixed', 'percentage']),
  value: z.coerce.number().finite().min(0),
  allocationMode: z.enum(['proportional', 'equal', 'custom']).optional().default('proportional'),
  customAllocations: z
    .array(
      z.object({
        itemIndex: z.coerce.number().int().min(0).optional(),
        expenseItemId: z.string().regex(objectIdRegex).optional(),
        amount: z.coerce.number().int(),
      })
    )
    .optional()
    .default([]),
});

export const createExpenseSchema = z.object({
  title: z.string({ required_error: 'Expense title is required' }).trim().min(1).max(150),
  description: z.string().trim().max(500).optional().default(''),
  items: z.array(expenseItemInputSchema).min(1, 'Expense must contain at least one item'),
  adjustments: z.array(adjustmentInputSchema).optional().default([]),
});

export const updateExpenseSchema = z
  .object({
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(500).optional(),
    adjustments: z.array(adjustmentInputSchema).optional(),
    status: z.enum(['active', 'voided']).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided',
  });

export const listExpensesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  status: z.enum(['active', 'voided']).optional(),
  search: z.string().trim().max(100).optional().default(''),
});
