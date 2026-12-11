import { describe, expect, it } from 'vitest';
import {
  candidateRows,
  rowDepths,
  rowKey,
} from '../../../../src/modules/seating/seatCandidates.js';
import { SeatLayoutFactory } from '../../../../src/modules/venues/layouts/SeatLayoutFactory.js';
import type { LayoutConfig } from '../../../../src/modules/venues/venue.types.js';

const factory = new SeatLayoutFactory();
const build = (layout: LayoutConfig) => ({ layout, sections: factory.create(layout).sections });
const PRICES = { STANDARD: 100, PREMIUM: 200, VIP: 300, ACCESSIBLE: 100 } as const;
const base = { taken: new Set<string>(), priceOf: (c: keyof typeof PRICES) => PRICES[c] };

describe('rowDepths', () => {
  it('ranks theatre rows from the stage back, orchestra before balcony', () => {
    const { layout, sections } = build({
      type: 'THEATER',
      orchestraRows: 3,
      balconyRows: 2,
      seatsPerRow: 4,
      rowWidening: 0,
      premiumRows: 1,
    });
    expect(rowDepths(layout, sections)).toEqual([
      [0, 0.25, 0.5],
      [0.75, 1],
    ]);
  });

  it('ranks each stadium stand on its own', () => {
    const { layout, sections } = build({
      type: 'STADIUM',
      stands: 2,
      rowsPerStand: 3,
      seatsPerRow: 4,
      vipStands: [],
    });
    expect(rowDepths(layout, sections)).toEqual([
      [0, 0.5, 1],
      [0, 0.5, 1],
    ]);
  });

  it('gives a single row depth 0', () => {
    const { layout, sections } = build({ type: 'FLAT', rows: 1, seatsPerRow: 3, aisleEvery: 0 });
    expect(rowDepths(layout, sections)).toEqual([[0]]);
  });
});

describe('candidateRows', () => {
  const flat = build({ type: 'FLAT', rows: 2, seatsPerRow: 6, aisleEvery: 3 });

  it('keeps seat order, prices seats and flags aisles', () => {
    const rows = candidateRows(flat.layout, flat.sections, base);
    expect(rows.map((r) => [r.key, r.depth])).toEqual([
      ['FLR:A', 0],
      ['FLR:B', 1],
    ]);
    const [a] = rows;
    expect(a!.seats.map((s) => s.id)).toEqual([
      'FLR-A-1',
      'FLR-A-2',
      'FLR-A-3',
      'FLR-A-4',
      'FLR-A-5',
      'FLR-A-6',
    ]);
    expect(a!.seats.map((s) => Boolean(s.aisleBefore))).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(a!.seats.every((s) => s.available && s.price === 100)).toBe(true);
  });

  it('marks taken seats, other categories and seats over budget unavailable', () => {
    const theatre = build({
      type: 'THEATER',
      orchestraRows: 2,
      balconyRows: 0,
      seatsPerRow: 3,
      rowWidening: 0,
      premiumRows: 1,
    });
    const taken = candidateRows(theatre.layout, theatre.sections, {
      ...base,
      taken: new Set(['ORC-A-2']),
    });
    expect(taken[0]!.seats.map((s) => s.available)).toEqual([true, false, true]);

    const premiumOnly = candidateRows(theatre.layout, theatre.sections, {
      ...base,
      categories: ['PREMIUM'],
    });
    expect(premiumOnly[0]!.seats.every((s) => s.available)).toBe(true);
    expect(premiumOnly[1]!.seats.some((s) => s.available)).toBe(false);

    const cheap = candidateRows(theatre.layout, theatre.sections, { ...base, maxPrice: 150 });
    expect(cheap[0]!.seats.some((s) => s.available)).toBe(false);
    expect(cheap[1]!.seats.every((s) => s.available)).toBe(true);
  });

  it('treats an empty category list as no filter', () => {
    const rows = candidateRows(flat.layout, flat.sections, { ...base, categories: [] });
    expect(rows.every((r) => r.seats.every((s) => s.available))).toBe(true);
  });

  it('builds row keys from section and row', () => {
    expect(rowKey('ORC', 'B')).toBe('ORC:B');
  });
});
