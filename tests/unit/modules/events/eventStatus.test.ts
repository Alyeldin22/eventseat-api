import { describe, expect, it } from 'vitest';
import { lowestPrice, priceFor } from '../../../../src/modules/events/event.types.js';
import { assertTransition, canTransition } from '../../../../src/modules/events/eventStatus.js';

describe('event status transitions', () => {
  it.each([
    ['DRAFT', 'PUBLISHED', true],
    ['DRAFT', 'CANCELLED', true],
    ['PUBLISHED', 'CANCELLED', true],
    ['PUBLISHED', 'DRAFT', false],
    ['CANCELLED', 'PUBLISHED', false],
    ['CANCELLED', 'DRAFT', false],
    ['DRAFT', 'DRAFT', false],
  ] as const)('%s → %s allowed: %s', (from, to, allowed) => {
    expect(canTransition(from, to)).toBe(allowed);
  });

  it('throws INVALID_STATUS_TRANSITION with both states', () => {
    expect(() => assertTransition('CANCELLED', 'PUBLISHED')).toThrow(
      expect.objectContaining({
        code: 'INVALID_STATUS_TRANSITION',
        details: { from: 'CANCELLED', to: 'PUBLISHED' },
      }),
    );
  });
});

describe('event pricing helpers', () => {
  const pricing = { currency: 'EGP' as const, tiers: { STANDARD: 500, VIP: 1_500, PREMIUM: 300 } };

  it('finds the cheapest tier', () => {
    expect(lowestPrice(pricing)).toBe(300);
    expect(lowestPrice({ currency: 'EGP', tiers: { STANDARD: 0 } })).toBe(0);
  });

  it('falls back to STANDARD for categories without their own price', () => {
    expect(priceFor(pricing, 'VIP')).toBe(1_500);
    expect(priceFor(pricing, 'ACCESSIBLE')).toBe(500);
  });
});
