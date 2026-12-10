import { describe, expect, it } from 'vitest';
import { BOOKING_STATUSES } from '../../../../src/modules/bookings/booking.types.js';
import {
  bookingStateFor,
  type TransitionContext,
} from '../../../../src/modules/bookings/state/index.js';
import { at, booking, HOUR, MINUTE } from '../../../helpers/bookingFixtures.js';

const ctx = (msFromT0: number, cutoffHours = 24): TransitionContext => ({
  now: at(msFromT0),
  cancellationCutoffMs: cutoffHours * HOUR,
});

describe('booking lifecycle (State pattern)', () => {
  it('has one shared state object per status', () => {
    for (const status of BOOKING_STATUSES) {
      expect(bookingStateFor(status).status).toBe(status);
      expect(bookingStateFor(status)).toBe(bookingStateFor(status));
    }
  });

  it('marks which states lock seats and which are final', () => {
    const summary = BOOKING_STATUSES.map((s) => {
      const state = bookingStateFor(s);
      return [s, state.locksSeats, state.isFinal];
    });
    expect(summary).toEqual([
      ['HELD', true, false],
      ['CONFIRMED', true, false],
      ['CANCELLED', false, true],
      ['EXPIRED', false, true],
    ]);
  });

  describe('HELD', () => {
    const held = bookingStateFor('HELD');

    it('confirms within the hold window and sells the seats', () => {
      expect(held.confirm(booking(), ctx(9 * MINUTE))).toEqual({
        from: 'HELD',
        to: 'CONFIRMED',
        seats: 'SELL',
        patch: { status: 'CONFIRMED', confirmedAt: at(9 * MINUTE) },
      });
    });

    it('refuses to confirm once the hold has ended (the end is exclusive)', () => {
      expect(() => held.confirm(booking(), ctx(10 * MINUTE))).toThrow(
        expect.objectContaining({ code: 'BOOKING_EXPIRED' }),
      );
    });

    it('cancels at any time and releases the seats', () => {
      expect(held.cancel(booking(), ctx(MINUTE))).toMatchObject({
        to: 'CANCELLED',
        seats: 'RELEASE',
        patch: { cancelledAt: at(MINUTE) },
      });
    });

    it('expires only after the hold window', () => {
      expect(() => held.expire(booking(), ctx(5 * MINUTE))).toThrow(
        expect.objectContaining({ code: 'INVALID_STATUS_TRANSITION' }),
      );
      expect(held.expire(booking(), ctx(10 * MINUTE))).toMatchObject({
        to: 'EXPIRED',
        seats: 'RELEASE',
        patch: { status: 'EXPIRED', expiredAt: at(10 * MINUTE) },
      });
    });

    it('offers confirm and cancel while running, only cancel after', () => {
      expect(held.availableActions(booking(), ctx(MINUTE))).toEqual(['confirm', 'cancel']);
      expect(held.availableActions(booking(), ctx(11 * MINUTE))).toEqual(['cancel']);
    });
  });

  describe('CONFIRMED', () => {
    const confirmed = bookingStateFor('CONFIRMED');
    const b = booking({ status: 'CONFIRMED', confirmedAt: at(MINUTE) });

    it('cancels before the cut-off and releases the seats', () => {
      expect(confirmed.cancel(b, ctx(HOUR))).toMatchObject({
        from: 'CONFIRMED',
        to: 'CANCELLED',
        seats: 'RELEASE',
      });
    });

    it('refuses cancellation inside the cut-off before the event', () => {
      // Event starts at T0 + 240h; a 24h cut-off closes at T0 + 216h.
      expect(() => confirmed.cancel(b, ctx(216 * HOUR))).toThrow(
        expect.objectContaining({
          code: 'BOOKING_NOT_CANCELLABLE',
          details: { deadline: at(216 * HOUR).toISOString() },
        }),
      );
      expect(() => confirmed.cancel(b, ctx(215 * HOUR))).not.toThrow();
    });

    it('cannot be confirmed again or expired', () => {
      expect(() => confirmed.confirm(b, ctx(HOUR))).toThrow(
        expect.objectContaining({
          code: 'INVALID_STATUS_TRANSITION',
          details: { from: 'CONFIRMED', action: 'confirm' },
        }),
      );
      expect(() => confirmed.expire(b, ctx(HOUR))).toThrow(/cannot be expired/);
      expect(confirmed.availableActions(b, ctx(HOUR))).toEqual(['cancel']);
      expect(confirmed.availableActions(b, ctx(230 * HOUR))).toEqual([]);
    });
  });

  describe('terminal states', () => {
    it('CANCELLED accepts nothing', () => {
      const cancelled = bookingStateFor('CANCELLED');
      const b = booking({ status: 'CANCELLED' });
      for (const action of ['confirm', 'cancel', 'expire'] as const) {
        expect(() => cancelled.apply(action, b, ctx(MINUTE))).toThrow(
          expect.objectContaining({ code: 'INVALID_STATUS_TRANSITION' }),
        );
      }
      expect(cancelled.availableActions(b, ctx(MINUTE))).toEqual([]);
    });

    it('EXPIRED explains a late confirmation as an expired hold', () => {
      const expired = bookingStateFor('EXPIRED');
      const b = booking({ status: 'EXPIRED' });
      expect(() => expired.confirm(b, ctx(MINUTE))).toThrow(
        expect.objectContaining({ code: 'BOOKING_EXPIRED' }),
      );
      expect(() => expired.cancel(b, ctx(MINUTE))).toThrow(/cannot be cancelled/);
      expect(expired.availableActions(b, ctx(MINUTE))).toEqual([]);
    });
  });
});
