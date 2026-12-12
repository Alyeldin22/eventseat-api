import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/http/pagination.js';
import { csvOf, objectIdSchema } from '../../shared/http/schemas.js';
import { TicketStatus } from './ticket.types.js';

export const listMyTicketsQuerySchema = paginationQuerySchema.extend({
  status: csvOf(z.enum(TicketStatus)).optional(),
  eventId: objectIdSchema.optional(),
});

export const checkInSchema = z.object({
  /** A scanned QR payload or a typed short code. */
  code: z.string().trim().min(1).max(200),
});

export type ListMyTicketsQuery = z.output<typeof listMyTicketsQuerySchema>;
export type CheckInInput = z.output<typeof checkInSchema>;
