import { model, Schema, type Types } from 'mongoose';
import { FIXED_PRICING } from '../../pricing/pricing.types.js';
import { LAYOUT_TYPES } from '../../venues/venue.types.js';
import {
  CURRENCIES,
  EVENT_CATEGORIES,
  EVENT_STATUSES,
  type EventCategory,
  type EventPricing,
  type EventStatus,
} from '../event.types.js';

const price = { type: Number, min: 0 };

const eventSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, default: '', maxlength: 5_000 },
    category: { type: String, required: true, enum: EVENT_CATEGORIES },
    status: { type: String, required: true, enum: EVENT_STATUSES },
    organizerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    venue: {
      id: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
      name: { type: String, required: true },
      city: { type: String, required: true },
      layoutType: { type: String, required: true, enum: LAYOUT_TYPES },
      capacity: { type: Number, required: true },
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    pricing: {
      currency: { type: String, required: true, enum: CURRENCIES },
      tiers: {
        STANDARD: { ...price, required: true },
        PREMIUM: price,
        VIP: price,
        ACCESSIBLE: price,
      },
      // A small discriminated union validated by Zod at the API boundary.
      strategy: { type: Schema.Types.Mixed, default: () => ({ ...FIXED_PRICING }) },
    },
    priceFrom: { type: Number, required: true, min: 0 },
    imageUrl: { type: String, default: null },
    tags: { type: [String], default: [] },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

// Public listing: published, upcoming, by date.
eventSchema.index({ status: 1, startsAt: 1 });
// Organizer dashboard.
eventSchema.index({ organizerId: 1, startsAt: -1 });
// Double-booking check and "events at this venue".
eventSchema.index({ 'venue.id': 1, startsAt: 1, endsAt: 1 });
eventSchema.index({ status: 1, 'venue.city': 1, startsAt: 1 });
eventSchema.index({ status: 1, priceFrom: 1 });

export interface EventDocument {
  _id: Types.ObjectId;
  title: string;
  description: string;
  category: EventCategory;
  status: EventStatus;
  organizerId: Types.ObjectId;
  venue: {
    id: Types.ObjectId;
    name: string;
    city: string;
    layoutType: (typeof LAYOUT_TYPES)[number];
    capacity: number;
  };
  startsAt: Date;
  endsAt: Date;
  pricing: EventPricing;
  priceFrom: number;
  imageUrl: string | null;
  tags: string[];
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const EventModel = model('Event', eventSchema);
