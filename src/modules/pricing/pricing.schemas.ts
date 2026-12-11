import { z } from 'zod';
import { FIXED_PRICING, PricingStrategyType } from './pricing.types.js';

/** At most +200 % or -90 % from one rule. */
const adjustmentBps = z.number().int().min(-9_000).max(20_000);
const discountBps = z.number().int().min(0).max(9_000);
const share = z.number().min(0).max(1);

const demandStepSchema = z.object({ occupancy: share, adjustmentBps }).strict();

/** One strategy per event, validated as a discriminated union on `type`. */
export const pricingStrategySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(PricingStrategyType.FIXED) }).strict(),
  z
    .object({
      type: z.literal(PricingStrategyType.DEMAND),
      steps: z
        .array(demandStepSchema)
        .min(1)
        .max(10)
        .refine(
          (steps) => steps.every((step, i) => i === 0 || step.occupancy > steps[i - 1]!.occupancy),
          { message: 'Demand steps must be in strictly ascending order of occupancy' },
        ),
    })
    .strict(),
  z
    .object({
      type: z.literal(PricingStrategyType.EARLY_BIRD),
      daysBefore: z.number().int().min(1).max(365),
      discountBps,
    })
    .strict(),
  z
    .object({
      type: z.literal(PricingStrategyType.LAST_MINUTE),
      hoursBefore: z
        .number()
        .int()
        .min(1)
        .max(24 * 14),
      discountBps,
      maxOccupancy: share,
    })
    .strict(),
]);

/** Events created before dynamic pricing, or without a choice, use fixed prices. */
export const pricingStrategyWithDefault = pricingStrategySchema.default(() => ({
  ...FIXED_PRICING,
}));
