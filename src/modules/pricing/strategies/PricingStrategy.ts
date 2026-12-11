import type { PriceAdjustment, PricingContext, PricingStrategyType } from '../pricing.types.js';

/**
 * Strategy pattern: every pricing rule answers the same question, "which
 * adjustments apply right now?", so the calculator and the services never
 * branch on the strategy type. A strategy is pure: same context, same answer.
 */
export interface PricingStrategy {
  readonly type: PricingStrategyType;
  adjustments(context: PricingContext): PriceAdjustment[];
}
