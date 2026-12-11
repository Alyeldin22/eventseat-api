import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/http/pagination.js';
import { pricingStrategyWithDefault } from '../pricing/pricing.schemas.js';
import { csvOf, objectIdSchema } from '../../shared/http/schemas.js';
import { EVENT_SORTS } from './event.repository.js';
import { CURRENCIES, EventCategory, EventStatus } from './event.types.js';

const objectId = objectIdSchema;
const minorUnits = z.number().int().min(0).max(100_000_000);

const pricingSchema = z.object({
  currency: z.enum(CURRENCIES),
  tiers: z
    .object({
      STANDARD: minorUnits,
      PREMIUM: minorUnits.optional(),
      VIP: minorUnits.optional(),
      ACCESSIBLE: minorUnits.optional(),
    })
    .strict(),
  strategy: pricingStrategyWithDefault,
});

const tagsSchema = z
  .array(z.string().trim().toLowerCase().min(1).max(30))
  .max(10)
  .transform((tags) => [...new Set(tags)]);

const eventFields = {
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(5_000).default(''),
  category: z.enum(EventCategory),
  venueId: objectId,
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  pricing: pricingSchema,
  imageUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable()
    .default(null),
  tags: tagsSchema.default([]),
};

const endsAfterStart = <T extends { startsAt?: Date; endsAt?: Date }>(value: T) =>
  !value.startsAt || !value.endsAt || value.endsAt > value.startsAt;
const endsAfterStartIssue = { path: ['endsAt'], message: 'The event must end after it starts' };

export const createEventSchema = z
  .object({ ...eventFields, publish: z.boolean().default(false) })
  .refine(endsAfterStart, endsAfterStartIssue);

export const updateEventSchema = z
  .object({
    title: eventFields.title,
    description: z.string().trim().max(5_000),
    category: eventFields.category,
    venueId: eventFields.venueId,
    startsAt: eventFields.startsAt,
    endsAt: eventFields.endsAt,
    pricing: eventFields.pricing,
    imageUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .nullable(),
    tags: tagsSchema,
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Nothing to update' })
  .refine(endsAfterStart, endsAfterStartIssue);

export const listEventsQuerySchema = paginationQuerySchema
  .extend({
    q: z.string().trim().min(1).max(100).optional(),
    category: csvOf(z.enum(EventCategory)).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    venueId: objectId.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z.enum(EVENT_SORTS).default('date'),
  })
  .refine((q) => !q.from || !q.to || q.to > q.from, {
    path: ['to'],
    message: '`to` must be after `from`',
  });

export const listMyEventsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  status: csvOf(z.enum(EventStatus)).optional(),
  sort: z.enum(EVENT_SORTS).default('date'),
});

export type CreateEventInput = z.output<typeof createEventSchema>;
export type UpdateEventInput = z.output<typeof updateEventSchema>;
export type ListEventsQuery = z.output<typeof listEventsQuerySchema>;
export type ListMyEventsQuery = z.output<typeof listMyEventsQuerySchema>;
