/** Abstraction over time so services stay deterministic under test. */
export interface Clock {
  now(): Date;
  uptimeSeconds(): number;
}

export const systemClock: Clock = {
  now: () => new Date(),
  uptimeSeconds: () => process.uptime(),
};
