import { model, Schema, type Types } from 'mongoose';
import {
  LAYOUT_TYPES,
  type LayoutConfig,
  SEAT_CATEGORIES,
  SECTION_KINDS,
  type Section,
} from '../venue.types.js';

const seatSchema = new Schema(
  {
    id: { type: String, required: true },
    number: { type: Number, required: true },
    category: { type: String, required: true, enum: SEAT_CATEGORIES },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
  },
  { _id: false },
);

const rowSchema = new Schema(
  { label: { type: String, required: true }, seats: { type: [seatSchema], default: [] } },
  { _id: false },
);

const sectionSchema = new Schema(
  {
    code: { type: String, required: true },
    kind: { type: String, required: true, enum: SECTION_KINDS },
    index: { type: Number, required: true },
    name: { type: String, required: true },
    rows: { type: [rowSchema], default: [] },
  },
  { _id: false },
);

const venueSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    address: { type: String, required: true, trim: true, maxlength: 200 },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Validated by Zod before it gets here; kept so the map can be regenerated.
    layout: { type: Schema.Types.Mixed, required: true },
    layoutType: { type: String, required: true, enum: LAYOUT_TYPES },
    sections: { type: [sectionSchema], default: [] },
    capacity: { type: Number, required: true, min: 1 },
  },
  { timestamps: true, versionKey: false },
);

venueSchema.index({ city: 1, name: 1 });

/** Lean document shape (nested arrays are typed by hand; inference gets them wrong). */
export interface VenueDocument {
  _id: Types.ObjectId;
  name: string;
  city: string;
  address: string;
  ownerId: Types.ObjectId;
  layout: LayoutConfig;
  layoutType: LayoutConfig['type'];
  sections: Section[];
  capacity: number;
  createdAt: Date;
  updatedAt: Date;
}

export const VenueModel = model('Venue', venueSchema);
