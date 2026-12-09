import { describe, expect, it } from 'vitest';
import { FlatLayoutBuilder } from '../../../../src/modules/venues/layouts/FlatLayoutBuilder.js';
import {
  MAX_VENUE_CAPACITY,
  SeatLayoutFactory,
} from '../../../../src/modules/venues/layouts/SeatLayoutFactory.js';
import { rowLabel } from '../../../../src/modules/venues/layouts/rowLabel.js';
import type {
  FlatLayoutConfig,
  Seat,
  Section,
  StadiumLayoutConfig,
  TheaterLayoutConfig,
} from '../../../../src/modules/venues/venue.types.js';

const theater: TheaterLayoutConfig = {
  type: 'THEATER',
  orchestraRows: 4,
  balconyRows: 2,
  seatsPerRow: 10,
  rowWidening: 2,
  premiumRows: 2,
};
const stadium: StadiumLayoutConfig = {
  type: 'STADIUM',
  stands: 4,
  rowsPerStand: 3,
  seatsPerRow: 5,
  vipStands: [1],
};
const flat: FlatLayoutConfig = { type: 'FLAT', rows: 3, seatsPerRow: 8, aisleEvery: 4 };

const allSeats = (sections: Section[]): Seat[] =>
  sections.flatMap((section) => section.rows.flatMap((row) => row.seats));

describe('rowLabel', () => {
  it('uses spreadsheet-style labels', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(rowLabel)).toEqual([
      'A',
      'B',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });

  it('rejects negative and fractional indexes', () => {
    expect(() => rowLabel(-1)).toThrow(RangeError);
    expect(() => rowLabel(1.5)).toThrow(RangeError);
  });
});

describe('SeatLayoutFactory', () => {
  const factory = new SeatLayoutFactory();

  it.each([theater, stadium, flat])('gives every $type seat a unique id', (config) => {
    const { sections } = factory.create(config);
    const ids = allSeats(sections).map((seat) => seat.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reports capacity as the number of generated seats', () => {
    for (const config of [theater, stadium, flat]) {
      const layout = factory.create(config);
      expect(layout.capacity).toBe(allSeats(layout.sections).length);
    }
  });

  it('builds a theatre with widening, curved rows and graded categories', () => {
    const { sections, capacity } = factory.create(theater);

    expect(sections.map((s) => s.code)).toEqual(['ORC', 'BAL']);
    const [orchestra, balcony] = sections as [Section, Section];
    expect(orchestra.rows.map((r) => r.seats.length)).toEqual([10, 12, 14, 16]);
    expect(balcony.rows.map((r) => r.label)).toEqual(['E', 'F']);
    expect(balcony.rows.map((r) => r.seats.length)).toEqual([18, 20]);
    expect(capacity).toBe(10 + 12 + 14 + 16 + 18 + 20);

    const front = orchestra.rows[0]!.seats;
    expect(front.every((seat) => seat.category === 'PREMIUM')).toBe(true);
    // centred on x = 0 and curved: the edge seats sit closer to the stage
    expect(front[0]!.x).toBeCloseTo(-front.at(-1)!.x);
    expect(front[0]!.y).toBeLessThan(front[4]!.y);

    const lastOrchestraRow = orchestra.rows.at(-1)!.seats;
    expect(lastOrchestraRow[0]!.category).toBe('ACCESSIBLE');
    expect(lastOrchestraRow.at(-1)!.category).toBe('ACCESSIBLE');
    expect(lastOrchestraRow[1]!.category).toBe('STANDARD');
    expect(balcony.rows[0]!.seats.every((seat) => seat.category === 'VIP')).toBe(true);
    expect(balcony.rows[0]!.seats[0]!.y).toBeGreaterThan(lastOrchestraRow[0]!.y);
  });

  it('omits the balcony when it has no rows', () => {
    const { sections } = factory.create({ ...theater, balconyRows: 0 });
    expect(sections.map((s) => s.kind)).toEqual(['ORCHESTRA']);
  });

  it('builds stadium stands around the field with VIP stands', () => {
    const { sections, capacity } = factory.create(stadium);

    expect(sections.map((s) => s.code)).toEqual(['S1', 'S2', 'S3', 'S4']);
    expect(sections.map((s) => s.index)).toEqual([1, 2, 3, 4]);
    expect(capacity).toBe(4 * 3 * 5);

    const middle = (section: Section) => section.rows[1]!.seats[2]!;
    expect(middle(sections[0]!).category).toBe('VIP');
    expect(middle(sections[1]!).category).toBe('STANDARD');
    expect(sections[0]!.rows[0]!.seats[0]!.category).toBe('ACCESSIBLE');

    // stand 1 at the top (negative y), stand 3 at the bottom
    expect(middle(sections[0]!).y).toBeLessThan(0);
    expect(middle(sections[2]!).y).toBeGreaterThan(0);
    // back rows are further from the centre
    const distance = (seat: Seat) => Math.hypot(seat.x / 1.4, seat.y);
    expect(distance(sections[0]!.rows[2]!.seats[2]!)).toBeGreaterThan(
      distance(sections[0]!.rows[0]!.seats[2]!),
    );
  });

  it('places a single-seat stadium row in the middle of the stand', () => {
    const { sections } = factory.create({ ...stadium, stands: 2, seatsPerRow: 1 });
    expect(sections[0]!.rows[0]!.seats[0]!.x).toBeCloseTo(0);
  });

  it('builds a flat floor with aisles and accessible front corners', () => {
    const { sections } = factory.create(flat);
    const [floor] = sections as [Section];

    expect(floor.kind).toBe('FLOOR');
    expect(floor.rows.map((r) => r.label)).toEqual(['A', 'B', 'C']);
    const xs = floor.rows[1]!.seats.map((seat) => seat.x);
    expect(xs).toEqual([0, 1, 2, 3, 5, 6, 7, 8]);
    expect(floor.rows[0]!.seats[0]!.category).toBe('ACCESSIBLE');
    expect(floor.rows[0]!.seats[7]!.category).toBe('ACCESSIBLE');
    expect(floor.rows[1]!.seats[0]!.category).toBe('STANDARD');
    expect(floor.rows[0]!.seats[0]!.id).toBe('FLR-A-1');
  });

  it('builds a flat floor without aisles', () => {
    const { sections } = factory.create({ ...flat, aisleEvery: 0 });
    expect(sections[0]!.rows[0]!.seats.map((seat) => seat.x)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('rejects layouts above the capacity ceiling with a validation error', () => {
    expect(() =>
      factory.create({ ...stadium, stands: 16, rowsPerStand: 60, seatsPerRow: 80 }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(MAX_VENUE_CAPACITY).toBeGreaterThan(1_000);
  });

  it('accepts new builders without touching callers and fails loudly for unknown types', () => {
    const onlyFlat = new SeatLayoutFactory([new FlatLayoutBuilder()]);
    expect(onlyFlat.supports('FLAT')).toBe(true);
    expect(onlyFlat.supports('THEATER')).toBe(false);
    expect(() => onlyFlat.create(theater)).toThrow(/No seat layout builder/);
  });
});
