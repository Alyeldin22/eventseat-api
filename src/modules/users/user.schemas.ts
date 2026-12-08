import { z } from 'zod';
import { Role } from './user.types.js';

export const userIdParamsSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid user id'),
});

export const changeRoleSchema = z.object({
  role: z.enum(Role),
});
