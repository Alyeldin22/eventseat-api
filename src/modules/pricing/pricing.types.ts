import type { SeatCategory } from '../venues/venue.types.js';

/**
 * Dynamic pricing: each event picks one strategy that adjusts its tier
 * prices. Adjustments are expressed in basis points (1 bp = 0.01 %) so all
 * money math stays in integers until the final rounding.
 */
export const PricingStrategyType = {
  /** Tier prices as entered by the organizer. */
  FIXED: 'FIXED',
  /** Prices rise in steps as the event fills up. */
  DEMAND: 'DEMAND',
  /** A discount for buying well ahead of the event. */
  EARLY_BIRD: 'EARLY_BIRD',
  /** A discount close to the start, only while seats are still unsold. */
  LAST_MINUTE: 'LAST_MINUTE',
} as const;
export type PricingStrategyType = (typeof PricingStrategyType)[keyof typeof PricingStrategyType];
export const PRICING_STRATEGY_TYPES: readonly PricingStrategyType[] =
  Object.values(PricingStrategyType);

export interface FixedPricingConfig {
  type: typeof PricingStrategyType.FIXED;
}

export interface DemandStep {
  /** Share of seats taken (held or sold), 0..1, from which the step applies. */
  occupancy: number;
  /** Price change in basis points, e.g. 1500 = +15 %. */
  adjustmentBps: number;
}

export interface DemandPricingConfig {
  type: typeof PricingStrategyType.DEMAND;
  /** Ascending by occupancy; the highest step reached applies. */
  steps: DemandStep[];
}

export interface EarlyBirdPricingConfig {
  type: typeof PricingStrategyType.EARLY_BIRD;
  /** The discount applies until this many days before the event starts. */
  daysBefore: number;
  /** Discount in basis points, e.g. 2000 = 20 % off. */
  discountBps: number;
}

export interface LastMinutePricingConfig {
  type: typeof PricingStrategyType.LAST_MINUTE;
  /** The discount starts this many hours before the event. */
  hoursBefore: number;
  discountBps: number;
  /** No discount once this share of seats is taken (0..1). */
  maxOccupancy: number;
}

export type PricingStrategyConfig =
  FixedPricingConfig | DemandPricingConfig | EarlyBirdPricingConfig | LastMinutePricingConfig;

export const FIXED_PRICING: Readonly<FixedPricingConfig> = Object.freeze({
  type: PricingStrategyType.FIXED,
});

/** Sensible defaults the organizer form starts from. */
export const DEFAULT_STRATEGY_CONFIGS: {
  readonly [K in PricingStrategyType]: Extract<PricingStrategyConfig, { type: K }>;
} = {
  FIXED: { type: 'FIXED' },
  DEMAND: {
    type: 'DEMAND',
    steps: [
      { occupancy: 0.5, adjustmentBps: 1_000 },
      { occupancy: 0.75, adjustmentBps: 2_000 },
      { occupancy: 0.9, adjustmentBps: 3_500 },
    ],
  },
  EARLY_BIRD: { type: 'EARLY_BIRD', daysBefore: 30, discountBps: 2_000 },
  LAST_MINUTE: { type: 'LAST_MINUTE', hoursBefore: 48, discountBps: 2_500, maxOccupancy: 0.8 },
};

/** One line of a price breakdown. */
export interface PriceAdjustment {
  /** Which rule produced it, for translation on the client (`pricing.adjustment.DEMAND`). */
  code: Exclude<PricingStrategyType, 'FIXED'>;
  /** Positive raises the price, negative lowers it. */
  basisPoints: number;
}

/** What the strategies know about the moment a price is asked for. */
export interface PricingContext {
  now: Date;
  startsAt: Date;
  /** Seats held or sold / capacity, 0..1. */
  occupancy: number;
}

export interface TierQuote {
  category: SeatCategory;
  /** The organizer's tier price, minor units. */
  basePrice: number;
  /** What a seat costs right now, minor units. */
  price: number;
  adjustments: PriceAdjustment[];
}
