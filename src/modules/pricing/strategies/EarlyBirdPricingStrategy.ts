import {
  type EarlyBirdPricingConfig,
  type PriceAdjustment,
  type PricingContext,
  PricingStrategyType,
} from '../pricing.types.js';
import type { PricingStrategy } from './PricingStrategy.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

/** A discount for buyers who commit early; it ends `daysBefore` days before the start. */
export class EarlyBirdPricingStrategy implements PricingStrategy {
  readonly type = PricingStrategyType.EARLY_BIRD;

  constructor(
    private readonly config: Pick<EarlyBirdPricingConfig, 'daysBefore' | 'discountBps'>,
  ) {}

  /** The instant the early-bird price ends. */
  endsAt(startsAt: Date): Date {
    return new Date(startsAt.getTime() - this.config.daysBefore * DAY_MS);
  }

  adjustments({ now, startsAt }: PricingContext): PriceAdjustment[] {
    if (now >= this.endsAt(startsAt) || this.config.discountBps === 0) return [];
    return [{ code: PricingStrategyType.EARLY_BIRD, basisPoints: -this.config.discountBps }];
  }
}
