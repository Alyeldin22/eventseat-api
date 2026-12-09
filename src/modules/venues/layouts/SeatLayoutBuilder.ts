import type { LayoutConfig, LayoutType, Seat, SeatCategory, Section } from '../venue.types.js';

/**
 * One concrete product line of the factory: turns a layout configuration of a
 * single type into sections, rows and seats.
 */
export interface SeatLayoutBuilder<C extends LayoutConfig = LayoutConfig> {
  readonly type: LayoutType;
  build(config: C): Section[];
}

/** Coordinates are rounded so documents stay small and snapshots stay stable. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function makeSeat(
  sectionCode: string,
  row: string,
  number: number,
  category: SeatCategory,
  x: number,
  y: number,
): Seat {
  return { id: `${sectionCode}-${row}-${number}`, number, category, x: round2(x), y: round2(y) };
}
