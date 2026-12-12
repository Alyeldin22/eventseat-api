import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/http/pagination.js';

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export type ListNotificationsQuery = z.output<typeof listNotificationsQuerySchema>;
