import { model, Schema, type Types } from 'mongoose';
import { CURRENCIES, type Currency } from '../../events/event.types.js';
import { SEAT_CATEGORIES, SECTION_KINDS } from '../../venues/venue.types.js';
import { BOOKING_STATUSES, type BookedSeat, type BookingStatus } from '../booking.types.js';

const bookedSeatSchema = new Schema(
  {
    seatId: { type: String, required: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    sectionKind: { type: String, required: true, enum: SECTION_KINDS },
    sectionIndex: { type: Number, required: true, min: 1 },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    category: { type: String, required: true, enum: SEAT_CATEGORIES },
    // Absent on bookings made before dynamic pricing; read back as `price`.
    basePrice: { type: Number, min: 0 },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const bookingSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    event: {
      id: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
      title: { type: String, required: true },
      startsAt: { type: Date, required: true },
      endsAt: { type: Date, required: true },
      venueName: { type: String, required: true },
      city: { type: String, required: true },
    },
    seats: { type: [bookedSeatSchema], required: true },
    currency: { type: String, required: true, enum: CURRENCIES },
    total: { type: Number, required: true, min: 0 },
    status: { type: String, required: true, enum: BOOKING_STATUSES },
    heldAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    confirmedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    // Optimistic-concurrency token, compared and incremented by conditional updates.
    version: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false },
);

// "My bookings", newest first.
bookingSchema.index({ userId: 1, createdAt: -1 });
// One running hold per user and event.
bookingSchema.index({ userId: 1, 'event.id': 1, status: 1 });
// Expiry sweep.
bookingSchema.index({ status: 1, expiresAt: 1 });

export interface BookingDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  event: {
    id: Types.ObjectId;
    title: string;
    startsAt: Date;
    endsAt: Date;
    venueName: string;
    city: string;
  };
  seats: BookedSeat[];
  currency: Currency;
  total: number;
  status: BookingStatus;
  heldAt: Date;
  expiresAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  expiredAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export const BookingModel = model('Booking', bookingSchema);
