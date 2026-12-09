export const LayoutType = {
  THEATER: 'THEATER',
  STADIUM: 'STADIUM',
  FLAT: 'FLAT',
} as const;
export type LayoutType = (typeof LayoutType)[keyof typeof LayoutType];
export const LAYOUT_TYPES: readonly LayoutType[] = Object.values(LayoutType);

export const SeatCategory = {
  STANDARD: 'STANDARD',
  PREMIUM: 'PREMIUM',
  VIP: 'VIP',
  ACCESSIBLE: 'ACCESSIBLE',
} as const;
export type SeatCategory = (typeof SeatCategory)[keyof typeof SeatCategory];
export const SEAT_CATEGORIES: readonly SeatCategory[] = Object.values(SeatCategory);

/** What a section is, so the web app can translate its name ("Stand 3", "المدرج 3"). */
export const SectionKind = {
  ORCHESTRA: 'ORCHESTRA',
  BALCONY: 'BALCONY',
  STAND: 'STAND',
  FLOOR: 'FLOOR',
} as const;
export type SectionKind = (typeof SectionKind)[keyof typeof SectionKind];
export const SECTION_KINDS: readonly SectionKind[] = Object.values(SectionKind);

export interface Seat {
  /** Stable, human-readable id unique within the venue: `<section>-<row>-<number>`. */
  id: string;
  number: number;
  category: SeatCategory;
  /** Seat-map coordinates in abstract units; the client scales them. */
  x: number;
  y: number;
}

export interface SeatRow {
  label: string;
  seats: Seat[];
}

export interface Section {
  code: string;
  kind: SectionKind;
  /** 1-based position among sections of the same kind. */
  index: number;
  name: string;
  rows: SeatRow[];
}

export interface TheaterLayoutConfig {
  type: typeof LayoutType.THEATER;
  orchestraRows: number;
  balconyRows: number;
  /** Seats in the front row; each row behind adds `rowWidening` seats. */
  seatsPerRow: number;
  rowWidening: number;
  /** Front orchestra rows sold as PREMIUM. */
  premiumRows: number;
}

export interface StadiumLayoutConfig {
  type: typeof LayoutType.STADIUM;
  /** Stands placed evenly around the field. */
  stands: number;
  rowsPerStand: number;
  seatsPerRow: number;
  /** 1-based stand numbers sold as VIP. */
  vipStands: number[];
}

export interface FlatLayoutConfig {
  type: typeof LayoutType.FLAT;
  rows: number;
  seatsPerRow: number;
  /** Leave a walking aisle after every N seats (0 = no aisles). */
  aisleEvery: number;
}

export type LayoutConfig = TheaterLayoutConfig | StadiumLayoutConfig | FlatLayoutConfig;

export interface VenueLayout {
  sections: Section[];
  capacity: number;
}

export interface Venue {
  id: string;
  name: string;
  city: string;
  address: string;
  ownerId: string;
  layout: LayoutConfig;
  sections: Section[];
  capacity: number;
  createdAt: Date;
  updatedAt: Date;
}

export type NewVenue = Omit<Venue, 'id' | 'createdAt' | 'updatedAt'>;

/** List view: everything except the (potentially large) seat map. */
export interface VenueSummary {
  id: string;
  name: string;
  city: string;
  address: string;
  layoutType: LayoutType;
  capacity: number;
  ownerId: string;
}

export interface PublicVenue extends VenueSummary {
  layout: LayoutConfig;
  sections: Section[];
}

export function toVenueSummary(venue: Venue): VenueSummary {
  return {
    id: venue.id,
    name: venue.name,
    city: venue.city,
    address: venue.address,
    layoutType: venue.layout.type,
    capacity: venue.capacity,
    ownerId: venue.ownerId,
  };
}

export function toPublicVenue(venue: Venue): PublicVenue {
  return { ...toVenueSummary(venue), layout: venue.layout, sections: venue.sections };
}

/** Seat categories that actually occur in a seat map. */
export function seatCategoriesIn(sections: readonly Section[]): Set<SeatCategory> {
  const found = new Set<SeatCategory>();
  for (const section of sections) {
    for (const row of section.rows) {
      for (const seat of row.seats) found.add(seat.category);
    }
  }
  return found;
}
