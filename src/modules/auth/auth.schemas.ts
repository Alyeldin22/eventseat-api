import { z } from 'zod';
import { SELF_SERVICE_ROLES } from '../users/user.types.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254));

export const PASSWORD_MIN_LENGTH = 8;

const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, 'Password must be at most 128 characters')
  .regex(/\p{L}/u, 'Password must contain a letter')
  .regex(/\p{N}/u, 'Password must contain a digit');

export const registerSchema = z.object({
  email,
  password: newPassword,
  name: z.string().trim().min(2).max(100),
  role: z.enum(SELF_SERVICE_ROLES).default('ATTENDEE'),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export type RegisterInput = z.output<typeof registerSchema>;
export type LoginInput = z.output<typeof loginSchema>;
