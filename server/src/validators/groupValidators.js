import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const createGroupSchema = z.object({
  name: z
    .string({ required_error: 'Group name is required' })
    .trim()
    .min(1, 'Group name is required')
    .max(100, 'Group name must be at most 100 characters'),
  description: z.string().trim().max(500).optional().default(''),
  memberUsernames: z.array(z.string().trim().min(1)).optional().default([]),
  memberIds: z.array(z.string().regex(objectIdRegex, 'Invalid userId')).optional().default([]),
});

export const updateGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'At least one field (name or description) must be provided',
  });

export const listGroupsQuerySchema = z.object({
  status: z.enum(['active', 'settled']).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  search: z.string().trim().max(100).optional().default(''),
});

export const addGroupMemberSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId').optional(),
    username: z.string().trim().min(1).optional(),
    role: z.enum(['admin', 'member']).optional().default('member'),
  })
  .refine((data) => Boolean(data.userId || data.username), {
    message: 'Either userId or username is required',
  });
