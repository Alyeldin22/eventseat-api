import { z } from 'zod';
import { MAX_SEATS_PER_REQUEST } from '../bookings/booking.schemas.js';

export const joinWaitlistSchema = z
  .object({
    quantity: z.number().int().min(1).max(MAX_SEATS_PER_REQUEST),
    accessible: z.boolean().default(false),
  })
  .strict();

export type JoinWaitlistInput = z.output<typeof joinWaitlistSchema>;
