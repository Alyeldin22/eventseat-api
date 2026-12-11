import { model, Schema, type Types } from 'mongoose';
import { WAITLIST_STATUSES, type WaitlistStatus } from '../waitlist.types.js';

const waitlistEntrySchema = new Schema(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    quantity: { type: Number, required: true, min: 1 },
    accessible: { type: Boolean, required: true, default: false },
    status: { type: String, required: true, enum: WAITLIST_STATUSES },
    // Denormalised from `status` (WAITING or OFFERED) for the partial unique index below.
    active: { type: Boolean, required: true },
    joinedAt: { type: Date, required: true },
    offeredAt: { type: Date, default: null },
    offerExpiresAt: { type: Date, default: null },
    leftAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false, collection: 'waitlistentries' },
);

// One active entry per user and event; finished entries stay for the record.
waitlistEntrySchema.index(
  { eventId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);
// Building the queue and expiring offers.
waitlistEntrySchema.index({ eventId: 1, status: 1, joinedAt: 1 });

export interface WaitlistEntryDocument {
  _id: Types.ObjectId;
  eventId: Types.ObjectId;
  userId: Types.ObjectId;
  quantity: number;
  accessible: boolean;
  status: WaitlistStatus;
  active: boolean;
  joinedAt: Date;
  offeredAt: Date | null;
  offerExpiresAt: Date | null;
  leftAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const WaitlistEntryModel = model('WaitlistEntry', waitlistEntrySchema);
