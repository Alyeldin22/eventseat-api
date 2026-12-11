import type { PricingStrategyConfig } from '../pricing/pricing.types.js';
import type { LayoutType, PublicVenue, SeatCategory } from '../venues/venue.types.js';

export const EventCategory = {
  CONCERT: 'CONCERT',
  THEATER: 'THEATER',
  SPORTS: 'SPORTS',
  CONFERENCE: 'CONFERENCE',
  COMEDY: 'COMEDY',
  FESTIVAL: 'FESTIVAL',
  OTHER: 'OTHER',
} as const;
export type EventCategory = (typeof EventCategory)[keyof typeof EventCategory];
export const EVENT_CATEGORIES: readonly EventCategory[] = Object.values(EventCategory);

export const EventStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  CANCELLED: 'CANCELLED',
} as const;
export type EventStatus = (typeof EventStatus)[keyof typeof EventStatus];
export const EVENT_STATUSES: readonly EventStatus[] = Object.values(EventStatus);

export const CURRENCIES = ['EGP', 'USD', 'EUR', 'SAR', 'AED'] as const;
export type Currency = (typeof CURRENCIES)[number];

/**
 * Ticket prices in minor units (piastres, cents) to avoid floating-point
 * money. STANDARD is required; a category without its own price falls back
 * to STANDARD. The tiers are base prices; `strategy` decides how they move
 * with demand and time (see `modules/pricing`).
 */
export interface EventPricing {
  currency: Currency;
  tiers: Partial<Record<SeatCategory, number>> & { STANDARD: number };
  strategy: PricingStrategyConfig;
}

/** Denormalised venue fields so event lists can filter and display without a join. */
export interface EventVenueSnapshot {
  id: string;
  name: string;
  city: string;
  layoutType: LayoutType;
  capacity: number;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  status: EventStatus;
  organizerId: string;
  venue: EventVenueSnapshot;
  startsAt: Date;
  endsAt: Date;
  pricing: EventPricing;
  /** Cheapest tier, stored so lists can sort and filter by price. */
  priceFrom: number;
  imageUrl: string | null;
  tags: string[];
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewEvent = Omit<Event, 'id' | 'createdAt' | 'updatedAt'>;

export type EventPatch = Partial<
  Pick<
    Event,
    | 'title'
    | 'description'
    | 'category'
    | 'status'
    | 'venue'
    | 'startsAt'
    | 'endsAt'
    | 'pricing'
    | 'priceFrom'
    | 'imageUrl'
    | 'tags'
    | 'publishedAt'
  >
>;

export interface PublicEvent {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  status: EventStatus;
  organizerId: string;
  venue: EventVenueSnapshot;
  startsAt: string;
  endsAt: string;
  pricing: EventPricing;
  priceFrom: number;
  imageUrl: string | null;
  tags: string[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Event page payload: the event plus the venue's full seat map. */
export interface EventDetails {
  event: PublicEvent;
  venue: PublicVenue;
}

export function toPublicEvent(event: Event): PublicEvent {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    category: event.category,
    status: event.status,
    organizerId: event.organizerId,
    venue: event.venue,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    pricing: event.pricing,
    priceFrom: event.priceFrom,
    imageUrl: event.imageUrl,
    tags: event.tags,
    publishedAt: event.publishedAt?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function lowestPrice(pricing: Pick<EventPricing, 'tiers'>): number {
  return Math.min(...Object.values(pricing.tiers).filter((value) => value !== undefined));
}

/** Base price of one seat category, falling back to STANDARD. */
export function priceFor(pricing: Pick<EventPricing, 'tiers'>, category: SeatCategory): number {
  return pricing.tiers[category] ?? pricing.tiers.STANDARD;
}
