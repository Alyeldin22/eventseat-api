import type { Seat, Section } from '../venues/venue.types.js';

export interface LocatedSeat {
  section: Pick<Section, 'code' | 'name'>;
  row: string;
  seat: Seat;
}

/** seatId → where the seat is. Built in one pass over the seat map, O(seats). */
export function indexSeats(sections: readonly Section[]): Map<string, LocatedSeat> {
  const index = new Map<string, LocatedSeat>();
  for (const section of sections) {
    for (const row of section.rows) {
      for (const seat of row.seats) {
        index.set(seat.id, {
          section: { code: section.code, name: section.name },
          row: row.label,
          seat,
        });
      }
    }
  }
  return index;
}
