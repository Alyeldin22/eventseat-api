import {
  type DemandPricingConfig,
  type DemandStep,
  type PriceAdjustment,
  type PricingContext,
  PricingStrategyType,
} from '../pricing.types.js';
import type { PricingStrategy } from './PricingStrategy.js';

/**
 * Surge pricing: the higher the occupancy, the higher the step. Steps are
 * sorted once; picking the step is a binary search for the last threshold
 * not above the current occupancy.
 */
export class DemandPricingStrategy implements PricingStrategy {
  readonly type = PricingStrategyType.DEMAND;
  private readonly steps: readonly DemandStep[];

  constructor(config: Pick<DemandPricingConfig, 'steps'>) {
    this.steps = [...config.steps].sort((a, b) => a.occupancy - b.occupancy);
  }

  adjustments({ occupancy }: PricingContext): PriceAdjustment[] {
    const step = this.stepFor(occupancy);
    if (!step || step.adjustmentBps === 0) return [];
    return [{ code: PricingStrategyType.DEMAND, basisPoints: step.adjustmentBps }];
  }

  private stepFor(occupancy: number): DemandStep | undefined {
    let low = 0;
    let high = this.steps.length - 1;
    let found: DemandStep | undefined;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const step = this.steps[mid]!;
      if (step.occupancy <= occupancy) {
        found = step;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return found;
  }
}
