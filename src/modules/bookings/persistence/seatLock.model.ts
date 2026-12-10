import { model, Schema, type Types } from 'mongoose';
import { SEAT_LOCK_STATES, type SeatLockState } from '../seatLock.repository.js';

/** Safety net: an orphaned hold (process crashed mid-request) is removed an hour after it expired. */
export const ORPHANED_HOLD_TTL_SECONDS = 3_600;

const seatLockSchema = new Schema(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    seatId: { type: String, required: true },
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    state: { type: String, required: true, enum: SEAT_LOCK_STATES },
    /** Set while HELD, removed when SOLD (so the TTL index never touches sold seats). */
    expiresAt: { type: Date },
  },
  { timestamps: true, versionKey: false, collection: 'seatlocks' },
);

// The invariant: at most one lock per seat per event.
seatLockSchema.index({ eventId: 1, seatId: 1 }, { unique: true });
seatLockSchema.index({ bookingId: 1 });
seatLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: ORPHANED_HOLD_TTL_SECONDS });

export interface SeatLockDocument {
  _id: Types.ObjectId;
  eventId: Types.ObjectId;
  seatId: string;
  bookingId: Types.ObjectId;
  userId: Types.ObjectId;
  state: SeatLockState;
  expiresAt?: Date;
}

export const SeatLockModel = model('SeatLock', seatLockSchema);
