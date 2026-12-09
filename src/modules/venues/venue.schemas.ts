import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/http/pagination.js';

const count = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const theaterSchema = z
  .object({
    type: z.literal('THEATER'),
    orchestraRows: count(1, 60),
    balconyRows: count(0, 30).default(0),
    seatsPerRow: count(2, 80),
    rowWidening: count(0, 4).default(0),
    premiumRows: count(0, 10).default(0),
  })
  .refine((c) => c.premiumRows <= c.orchestraRows, {
    path: ['premiumRows'],
    message: 'Premium rows cannot exceed orchestra rows',
  });

const stadiumSchema = z
  .object({
    type: z.literal('STADIUM'),
    stands: count(2, 16),
    rowsPerStand: count(1, 60),
    seatsPerRow: count(1, 80),
    vipStands: z.array(count(1, 16)).max(16).default([]),
  })
  .refine((c) => c.vipStands.every((stand) => stand <= c.stands), {
    path: ['vipStands'],
    message: 'VIP stands must exist in the stadium',
  })
  .transform((c) => ({ ...c, vipStands: [...new Set(c.vipStands)].sort((a, b) => a - b) }));

const flatSchema = z.object({
  type: z.literal('FLAT'),
  rows: count(1, 100),
  seatsPerRow: count(1, 100),
  aisleEvery: count(0, 50).default(0),
});

export const layoutConfigSchema = z.discriminatedUnion('type', [
  theaterSchema,
  stadiumSchema,
  flatSchema,
]);

export const createVenueSchema = z.object({
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(2).max(200),
  layout: layoutConfigSchema,
});

export const listVenuesQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  mine: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export type CreateVenueInput = z.output<typeof createVenueSchema>;
export type ListVenuesQuery = z.output<typeof listVenuesQuerySchema>;
