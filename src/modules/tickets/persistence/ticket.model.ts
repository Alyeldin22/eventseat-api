import { model, Schema, type Types } from 'mongoose';
import { SEAT_CATEGORIES, SECTION_KINDS } from '../../venues/venue.types.js';
import { TICKET_STATUSES, type TicketSeat, type TicketStatus } from '../ticket.types.js';

const ticketSeatSchema = new Schema(
  {
    seatId: { type: String, required: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    sectionKind: { type: String, required: true, enum: SECTION_KINDS },
    sectionIndex: { type: Number, required: true, min: 1 },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    category: { type: String, required: true, enum: SEAT_CATEGORIES },
  },
  { _id: false },
);

const ticketSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    event: {
      id: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
      title: { type: String, required: true },
      startsAt: { type: Date, required: true },
      endsAt: { type: Date, required: true },
      venueName: { type: String, required: true },
      city: { type: String, required: true },
    },
    seat: { type: ticketSeatSchema, required: true },
    shortCode: { type: String, required: true },
    status: { type: String, required: true, enum: TICKET_STATUSES },
    issuedAt: { type: Date, required: true },
    checkedInAt: { type: Date, default: null },
    checkedInBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

// One ticket per seat of a booking: makes issuing idempotent.
ticketSchema.index({ bookingId: 1, 'seat.seatId': 1 }, { unique: true });
// Manual check-in by short code, unique within an event.
ticketSchema.index({ 'event.id': 1, shortCode: 1 }, { unique: true });
// "My tickets", soonest event first.
ticketSchema.index({ userId: 1, 'event.startsAt': 1 });
// Door statistics.
ticketSchema.index({ 'event.id': 1, status: 1 });

export interface TicketDocument {
  _id: Types.ObjectId;
  bookingId: Types.ObjectId;
  userId: Types.ObjectId;
  event: {
    id: Types.ObjectId;
    title: string;
    startsAt: Date;
    endsAt: Date;
    venueName: string;
    city: string;
  };
  seat: TicketSeat;
  shortCode: string;
  status: TicketStatus;
  issuedAt: Date;
  checkedInAt: Date | null;
  checkedInBy: Types.ObjectId | null;
  voidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const TicketModel = model('Ticket', ticketSchema);
