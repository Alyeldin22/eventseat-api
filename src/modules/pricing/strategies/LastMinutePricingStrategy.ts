import {
  type LastMinutePricingConfig,
  type PriceAdjustment,
  type PricingContext,
  PricingStrategyType,
} from '../pricing.types.js';
import type { PricingStrategy } from './PricingStrategy.js';

const HOUR_MS = 60 * 60 * 1_000;

/**
 * Fills empty seats close to the start. The discount is only worth giving
 * while the event is not nearly full, so it switches off at `maxOccupancy`.
 */
export class LastMinutePricingStrategy implements PricingStrategy {
  readonly type = PricingStrategyType.LAST_MINUTE;

  constructor(
    private readonly config: Pick<
      LastMinutePricingConfig,
      'hoursBefore' | 'discountBps' | 'maxOccupancy'
    >,
  ) {}

  /** The instant the last-minute window opens. */
  startsAt(eventStartsAt: Date): Date {
    return new Date(eventStartsAt.getTime() - this.config.hoursBefore * HOUR_MS);
  }

  adjustments({ now, startsAt, occupancy }: PricingContext): PriceAdjustment[] {
    const inWindow = now >= this.startsAt(startsAt) && now < startsAt;
    if (!inWindow || occupancy >= this.config.maxOccupancy || this.config.discountBps === 0) {
      return [];
    }
    return [{ code: PricingStrategyType.LAST_MINUTE, basisPoints: -this.config.discountBps }];
  }
}
