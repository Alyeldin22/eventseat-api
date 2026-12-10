import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/http/pagination.js';
import { csvOf, objectIdSchema } from '../../shared/http/schemas.js';
import { BookingStatus } from './booking.types.js';

/** Hard ceiling for the payload; the business limit (`HOLD_MAX_SEATS`) is checked by the service. */
export const MAX_SEATS_PER_REQUEST = 50;

export const holdSeatsSchema = z.object({
  eventId: objectIdSchema,
  seatIds: z
    .array(z.string().trim().min(1).max(40))
    .min(1)
    .max(MAX_SEATS_PER_REQUEST)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Seats must not repeat' }),
});

export const listMyBookingsQuerySchema = paginationQuerySchema.extend({
  status: csvOf(z.enum(BookingStatus)).optional(),
});

export type HoldSeatsInput = z.output<typeof holdSeatsSchema>;
export type ListMyBookingsQuery = z.output<typeof listMyBookingsQuerySchema>;
