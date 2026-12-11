import type { Booking } from '../../src/modules/bookings/booking.types.js';

export const T0 = new Date('2026-12-09T10:00:00.000Z');
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const at = (msFromT0: number): Date => new Date(T0.getTime() + msFromT0);

/** A HELD booking for two seats, held at T0 for 10 minutes, for an event 10 days later. */
export function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 'b00000000000000000000001',
    userId: '0000000000000000000000a3',
    event: {
      id: 'e00000000000000000000001',
      title: 'Cairo Jazz Night',
      startsAt: at(240 * HOUR),
      endsAt: at(243 * HOUR),
      venueName: 'Cairo Opera House',
      city: 'Cairo',
    },
    seats: [
      {
        seatId: 'ORC-A-1',
        sectionCode: 'ORC',
        sectionName: 'Orchestra',
        sectionKind: 'ORCHESTRA',
        sectionIndex: 1,
        row: 'A',
        number: 1,
        category: 'PREMIUM',
        basePrice: 90_000,
        price: 90_000,
      },
      {
        seatId: 'ORC-A-2',
        sectionCode: 'ORC',
        sectionName: 'Orchestra',
        sectionKind: 'ORCHESTRA',
        sectionIndex: 1,
        row: 'A',
        number: 2,
        category: 'PREMIUM',
        basePrice: 90_000,
        price: 90_000,
      },
    ],
    currency: 'EGP',
    total: 180_000,
    status: 'HELD',
    heldAt: T0,
    expiresAt: at(10 * MINUTE),
    confirmedAt: null,
    cancelledAt: null,
    expiredAt: null,
    version: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}
