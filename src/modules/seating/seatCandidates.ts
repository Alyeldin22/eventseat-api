import type { CandidateRow } from '../../algorithms/bestSeats.js';
import {
  type LayoutConfig,
  LayoutType,
  type SeatCategory,
  type Section,
} from '../venues/venue.types.js';

export interface CandidateFilter {
  /** Seats that are held or sold. */
  taken: ReadonlySet<string>;
  /** Current price per seat category (after dynamic pricing). */
  priceOf: (category: SeatCategory) => number;
  /** Only these categories, when given. */
  categories?: readonly SeatCategory[] | undefined;
  /** Highest acceptable price per seat, minor units. */
  maxPrice?: number | undefined;
}

/**
 * How desirable each row is, as a depth in [0, 1] (0 = best).
 *
 * - Theatre: one ranking from the stage backwards, so the orchestra comes
 *   before the balcony.
 * - Stadium and flat floor: every section ranks its own rows, front row first
 *   (each stand is as good as the others; the row decides).
 */
export function rowDepths(layout: LayoutConfig, sections: readonly Section[]): number[][] {
  const depth = (index: number, count: number) => (count <= 1 ? 0 : index / (count - 1));
  if (layout.type === LayoutType.THEATER) {
    const total = sections.reduce((sum, section) => sum + section.rows.length, 0);
    let offset = 0;
    return sections.map((section) => {
      const depths = section.rows.map((_, r) => depth(offset + r, total));
      offset += section.rows.length;
      return depths;
    });
  }
  return sections.map((section) => section.rows.map((_, r) => depth(r, section.rows.length)));
}

/** Seat positions (0-based) that have an aisle right before them. */
function aisleBefore(layout: LayoutConfig, position: number): boolean {
  return (
    layout.type === LayoutType.FLAT &&
    layout.aisleEvery > 0 &&
    position > 0 &&
    position % layout.aisleEvery === 0
  );
}

/** Row key used by the algorithm and in suggestions: `<section>:<row>`. */
export const rowKey = (sectionCode: string, rowLabel: string): string =>
  `${sectionCode}:${rowLabel}`;

/**
 * Adapts a venue's seat map to the pure best-seats algorithm: rows in seat
 * order, each seat marked available or not, priced, with aisles flagged.
 */
export function candidateRows(
  layout: LayoutConfig,
  sections: readonly Section[],
  filter: CandidateFilter,
): CandidateRow[] {
  const depths = rowDepths(layout, sections);
  const allowed = filter.categories?.length ? new Set(filter.categories) : null;
  const rows: CandidateRow[] = [];

  sections.forEach((section, s) => {
    section.rows.forEach((row, r) => {
      rows.push({
        key: rowKey(section.code, row.label),
        depth: depths[s]![r]!,
        seats: row.seats.map((seat, position) => {
          const price = filter.priceOf(seat.category);
          const available =
            !filter.taken.has(seat.id) &&
            (!allowed || allowed.has(seat.category)) &&
            (filter.maxPrice === undefined || price <= filter.maxPrice);
          return {
            id: seat.id,
            available,
            price,
            ...(aisleBefore(layout, position) ? { aisleBefore: true } : {}),
          };
        }),
      });
    });
  });
  return rows;
}
