import { z } from 'zod';
import { Role, SELF_SERVICE_ROLES } from '../users/user.types.js';

const email = z.email({ error: 'Enter a valid email address' }).max(254);

/** At least 8 characters with a letter and a digit; capped so hashing stays cheap. */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/\p{L}/u, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email,
  password: passwordSchema,
  role: z.enum(SELF_SERVICE_ROLES).default('ATTENDEE'),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(128),
});

export const updateRoleSchema = z.object({
  role: z.enum(Role),
});

export type RegisterInput = z.output<typeof registerSchema>;
export type LoginInput = z.output<typeof loginSchema>;
