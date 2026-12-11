import type { SeatCategory } from '../venues/venue.types.js';
import type { PriceAdjustment, PricingContext, TierQuote } from './pricing.types.js';
import type { PricingStrategy } from './strategies/index.js';

const BPS = 10_000;
/** A price never drops below this share of the base price (10 %), whatever the rules say. */
export const MIN_PRICE_BPS = 1_000;

/**
 * Applies adjustments to a base price in minor units. Adjustments add up
 * (they do not compound), the total is floored at `MIN_PRICE_BPS` and the
 * result is rounded half up to a whole minor unit.
 */
export function applyAdjustments(
  basePrice: number,
  adjustments: readonly PriceAdjustment[],
): number {
  if (!Number.isInteger(basePrice) || basePrice < 0) {
    throw new RangeError(`basePrice must be a non-negative integer, got ${basePrice}`);
  }
  const totalBps = adjustments.reduce((sum, adjustment) => sum + adjustment.basisPoints, 0);
  const factor = Math.max(MIN_PRICE_BPS, BPS + totalBps);
  return Math.round((basePrice * factor) / BPS);
}

/** Quotes every tier of an event with one strategy evaluation. */
export function quoteTiers(
  tiers: Partial<Record<SeatCategory, number>>,
  strategy: PricingStrategy,
  context: PricingContext,
): TierQuote[] {
  const adjustments = strategy.adjustments(context);
  return Object.entries(tiers)
    .filter((entry): entry is [SeatCategory, number] => typeof entry[1] === 'number')
    .map(([category, basePrice]) => ({
      category,
      basePrice,
      price: applyAdjustments(basePrice, adjustments),
      adjustments,
    }));
}
