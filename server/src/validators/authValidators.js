import { z } from 'zod';

export const registerSchema = z.object({
  username: z
    .string({ required_error: 'Username is required' })
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(30, 'Username must be at most 30 characters')
    .regex(/^[A-Za-z0-9_]+$/, 'Username may contain only letters, numbers, and underscores')
    .transform((v) => v.toLowerCase()),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .email('Invalid email address')
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  displayName: z
    .string()
    .trim()
    .max(80, 'Display name must be at most 80 characters')
    .optional(),
});

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    usernameOrEmail: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
  })
  .refine(
    (data) => Boolean(data.identifier || data.usernameOrEmail || data.username || data.email),
    {
      message: 'Username or email is required',
      path: ['identifier'],
    }
  );

export const userSearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query is required').max(50),
  limit: z.coerce.number().int().min(1).max(25).optional().default(10),
});
