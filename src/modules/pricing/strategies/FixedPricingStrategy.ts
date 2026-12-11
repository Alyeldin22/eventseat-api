import { PricingStrategyType, type PriceAdjustment } from '../pricing.types.js';
import type { PricingStrategy } from './PricingStrategy.js';

/** Null object: the organizer's prices, unchanged. */
export class FixedPricingStrategy implements PricingStrategy {
  readonly type = PricingStrategyType.FIXED;

  adjustments(): PriceAdjustment[] {
    return [];
  }
}
