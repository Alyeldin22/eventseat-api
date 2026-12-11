import { describe, expect, it } from 'vitest';
import { createEventSchema } from '../../../../src/modules/events/event.schemas.js';
import { pricingStrategySchema } from '../../../../src/modules/pricing/pricing.schemas.js';
import { DEFAULT_STRATEGY_CONFIGS } from '../../../../src/modules/pricing/pricing.types.js';

describe('pricingStrategySchema', () => {
  it.each(Object.values(DEFAULT_STRATEGY_CONFIGS))('accepts the default $type config', (config) => {
    expect(pricingStrategySchema.parse(config)).toEqual(config);
  });

  it('rejects unknown types and unknown fields', () => {
    expect(pricingStrategySchema.safeParse({ type: 'AUCTION' }).success).toBe(false);
    expect(pricingStrategySchema.safeParse({ type: 'FIXED', discountBps: 10 }).success).toBe(false);
  });

  it('requires demand steps in strictly ascending occupancy', () => {
    const steps = (occupancies: number[]) => ({
      type: 'DEMAND',
      steps: occupancies.map((occupancy) => ({ occupancy, adjustmentBps: 500 })),
    });
    expect(pricingStrategySchema.safeParse(steps([0.2, 0.6])).success).toBe(true);
    expect(pricingStrategySchema.safeParse(steps([0.6, 0.2])).success).toBe(false);
    expect(pricingStrategySchema.safeParse(steps([0.5, 0.5])).success).toBe(false);
    expect(pricingStrategySchema.safeParse(steps([])).success).toBe(false);
    expect(pricingStrategySchema.safeParse(steps([1.2])).success).toBe(false);
  });

  it('bounds discounts and windows', () => {
    const earlyBird = { type: 'EARLY_BIRD', daysBefore: 30, discountBps: 2_000 };
    expect(pricingStrategySchema.safeParse({ ...earlyBird, discountBps: 9_500 }).success).toBe(
      false,
    );
    expect(pricingStrategySchema.safeParse({ ...earlyBird, daysBefore: 0 }).success).toBe(false);
    expect(pricingStrategySchema.safeParse({ ...earlyBird, discountBps: 10.5 }).success).toBe(
      false,
    );
  });
});

describe('event pricing input', () => {
  const event = {
    title: 'Demo night',
    category: 'CONCERT',
    venueId: '0000000000000000000000a1',
    startsAt: '2027-01-01T18:00:00.000Z',
    endsAt: '2027-01-01T21:00:00.000Z',
  };

  it('defaults to fixed pricing when no strategy is given', () => {
    const parsed = createEventSchema.parse({
      ...event,
      pricing: { currency: 'EGP', tiers: { STANDARD: 1_000 } },
    });
    expect(parsed.pricing.strategy).toEqual({ type: 'FIXED' });
  });

  it('keeps a chosen strategy', () => {
    const parsed = createEventSchema.parse({
      ...event,
      pricing: {
        currency: 'EGP',
        tiers: { STANDARD: 1_000 },
        strategy: DEFAULT_STRATEGY_CONFIGS.LAST_MINUTE,
      },
    });
    expect(parsed.pricing.strategy).toEqual(DEFAULT_STRATEGY_CONFIGS.LAST_MINUTE);
  });
});
