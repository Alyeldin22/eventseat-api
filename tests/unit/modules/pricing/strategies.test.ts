import { describe, expect, it } from 'vitest';
import { applyAdjustments, quoteTiers } from '../../../../src/modules/pricing/priceCalculator.js';
import {
  DEFAULT_STRATEGY_CONFIGS,
  type PricingContext,
  PricingStrategyType,
} from '../../../../src/modules/pricing/pricing.types.js';
import {
  DemandPricingStrategy,
  EarlyBirdPricingStrategy,
  FixedPricingStrategy,
  LastMinutePricingStrategy,
  pricingStrategyFor,
} from '../../../../src/modules/pricing/strategies/index.js';

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;
const STARTS = new Date('2027-03-01T18:00:00.000Z');
const before = (ms: number) => new Date(STARTS.getTime() - ms);
const ctx = (overrides: Partial<PricingContext> = {}): PricingContext => ({
  now: before(10 * DAY),
  startsAt: STARTS,
  occupancy: 0,
  ...overrides,
});

describe('FixedPricingStrategy', () => {
  it('never adjusts', () => {
    expect(new FixedPricingStrategy().adjustments()).toEqual([]);
  });
});

describe('DemandPricingStrategy', () => {
  const strategy = new DemandPricingStrategy(DEFAULT_STRATEGY_CONFIGS.DEMAND);

  it.each([
    [0, null],
    [0.49, null],
    [0.5, 1_000],
    [0.74, 1_000],
    [0.75, 2_000],
    [0.9, 3_500],
    [1, 3_500],
  ])('at occupancy %s applies %s bp', (occupancy, expected) => {
    const adjustments = strategy.adjustments(ctx({ occupancy }));
    expect(adjustments).toEqual(
      expected === null ? [] : [{ code: 'DEMAND', basisPoints: expected }],
    );
  });

  it('sorts unordered steps and does not mutate the config', () => {
    const steps = [
      { occupancy: 0.8, adjustmentBps: 500 },
      { occupancy: 0.2, adjustmentBps: 100 },
    ];
    const unordered = new DemandPricingStrategy({ steps });
    expect(unordered.adjustments(ctx({ occupancy: 0.5 }))[0]?.basisPoints).toBe(100);
    expect(steps[0]!.occupancy).toBe(0.8);
  });

  it('supports a step from zero and a zero step', () => {
    const strategy = new DemandPricingStrategy({
      steps: [
        { occupancy: 0, adjustmentBps: -500 },
        { occupancy: 0.5, adjustmentBps: 0 },
      ],
    });
    expect(strategy.adjustments(ctx({ occupancy: 0 }))[0]?.basisPoints).toBe(-500);
    expect(strategy.adjustments(ctx({ occupancy: 0.6 }))).toEqual([]);
  });

  it('applies nothing with no steps', () => {
    expect(new DemandPricingStrategy({ steps: [] }).adjustments(ctx({ occupancy: 1 }))).toEqual([]);
  });
});

describe('EarlyBirdPricingStrategy', () => {
  const strategy = new EarlyBirdPricingStrategy({ daysBefore: 30, discountBps: 2_000 });

  it('discounts until the cut-off, which is exclusive', () => {
    expect(strategy.adjustments(ctx({ now: before(31 * DAY) }))).toEqual([
      { code: 'EARLY_BIRD', basisPoints: -2_000 },
    ]);
    expect(strategy.adjustments(ctx({ now: before(30 * DAY) }))).toEqual([]);
    expect(strategy.adjustments(ctx({ now: before(1 * DAY) }))).toEqual([]);
  });

  it('exposes when the early-bird price ends', () => {
    expect(strategy.endsAt(STARTS)).toEqual(before(30 * DAY));
  });

  it('ignores occupancy', () => {
    expect(strategy.adjustments(ctx({ now: before(60 * DAY), occupancy: 1 }))).toHaveLength(1);
  });
});

describe('LastMinutePricingStrategy', () => {
  const strategy = new LastMinutePricingStrategy({
    hoursBefore: 48,
    discountBps: 2_500,
    maxOccupancy: 0.8,
  });

  it('discounts inside the window while the event is not nearly full', () => {
    expect(strategy.adjustments(ctx({ now: before(48 * HOUR), occupancy: 0.3 }))).toEqual([
      { code: 'LAST_MINUTE', basisPoints: -2_500 },
    ]);
    expect(strategy.adjustments(ctx({ now: before(1), occupancy: 0.79 }))).toHaveLength(1);
  });

  it('does not discount before the window, after the start or once nearly full', () => {
    expect(strategy.adjustments(ctx({ now: before(48 * HOUR + 1) }))).toEqual([]);
    expect(strategy.adjustments(ctx({ now: STARTS }))).toEqual([]);
    expect(strategy.adjustments(ctx({ now: before(HOUR), occupancy: 0.8 }))).toEqual([]);
  });

  it('exposes when the window opens', () => {
    expect(strategy.startsAt(STARTS)).toEqual(before(48 * HOUR));
  });
});

describe('pricingStrategyFor', () => {
  it.each(Object.values(PricingStrategyType))('builds the %s strategy', (type) => {
    expect(pricingStrategyFor(DEFAULT_STRATEGY_CONFIGS[type]).type).toBe(type);
  });

  it('shares the stateless fixed strategy', () => {
    expect(pricingStrategyFor({ type: 'FIXED' })).toBe(pricingStrategyFor({ type: 'FIXED' }));
  });

  it('rejects an unknown type that slipped past validation', () => {
    expect(() => pricingStrategyFor({ type: 'SURPRISE' } as never)).toThrow(/Unknown/);
  });
});

describe('applyAdjustments', () => {
  it('returns the base price without adjustments', () => {
    expect(applyAdjustments(12_345, [])).toBe(12_345);
  });

  it('adds adjustments instead of compounding them', () => {
    expect(
      applyAdjustments(10_000, [
        { code: 'DEMAND', basisPoints: 2_000 },
        { code: 'EARLY_BIRD', basisPoints: -1_000 },
      ]),
    ).toBe(11_000);
  });

  it('rounds half up to a whole minor unit', () => {
    expect(applyAdjustments(5, [{ code: 'DEMAND', basisPoints: 1_000 }])).toBe(6); // 5.5
    expect(applyAdjustments(999, [{ code: 'EARLY_BIRD', basisPoints: -3_333 }])).toBe(666);
  });

  it('never goes below 10 % of the base price', () => {
    expect(applyAdjustments(10_000, [{ code: 'LAST_MINUTE', basisPoints: -9_500 }])).toBe(1_000);
    expect(applyAdjustments(10_000, [{ code: 'LAST_MINUTE', basisPoints: -20_000 }])).toBe(1_000);
  });

  it('keeps free tickets free', () => {
    expect(applyAdjustments(0, [{ code: 'DEMAND', basisPoints: 5_000 }])).toBe(0);
  });

  it('rejects a base price that is not whole minor units', () => {
    expect(() => applyAdjustments(10.5, [])).toThrow(RangeError);
    expect(() => applyAdjustments(-1, [])).toThrow(RangeError);
  });
});

describe('quoteTiers', () => {
  it('quotes every set tier with the same adjustments', () => {
    const strategy = new DemandPricingStrategy(DEFAULT_STRATEGY_CONFIGS.DEMAND);
    const quotes = quoteTiers(
      { STANDARD: 10_000, VIP: 30_000, PREMIUM: undefined },
      strategy,
      ctx({ occupancy: 0.8 }),
    );
    expect(quotes).toEqual([
      {
        category: 'STANDARD',
        basePrice: 10_000,
        price: 12_000,
        adjustments: [{ code: 'DEMAND', basisPoints: 2_000 }],
      },
      {
        category: 'VIP',
        basePrice: 30_000,
        price: 36_000,
        adjustments: [{ code: 'DEMAND', basisPoints: 2_000 }],
      },
    ]);
  });
});
