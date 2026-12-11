import { type PricingStrategyConfig, PricingStrategyType } from '../pricing.types.js';
import { DemandPricingStrategy } from './DemandPricingStrategy.js';
import { EarlyBirdPricingStrategy } from './EarlyBirdPricingStrategy.js';
import { FixedPricingStrategy } from './FixedPricingStrategy.js';
import { LastMinutePricingStrategy } from './LastMinutePricingStrategy.js';
import type { PricingStrategy } from './PricingStrategy.js';

export type { PricingStrategy } from './PricingStrategy.js';
export {
  DemandPricingStrategy,
  EarlyBirdPricingStrategy,
  FixedPricingStrategy,
  LastMinutePricingStrategy,
};

const fixed = new FixedPricingStrategy();

/**
 * Picks the strategy for an event's stored configuration. The `switch` is
 * exhaustive over the union, so adding a strategy type without handling it
 * here is a compile error.
 */
export function pricingStrategyFor(config: PricingStrategyConfig): PricingStrategy {
  switch (config.type) {
    case PricingStrategyType.FIXED:
      return fixed;
    case PricingStrategyType.DEMAND:
      return new DemandPricingStrategy(config);
    case PricingStrategyType.EARLY_BIRD:
      return new EarlyBirdPricingStrategy(config);
    case PricingStrategyType.LAST_MINUTE:
      return new LastMinutePricingStrategy(config);
    default: {
      const unknown: never = config;
      throw new Error(`Unknown pricing strategy ${JSON.stringify(unknown)}`);
    }
  }
}
