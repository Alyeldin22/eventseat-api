import { ascendingBy, type Comparator, descendingBy, MinHeap, withTieBreaker } from './minHeap.js';

/**
 * Best-available adjacent seats for a group.
 *
 * Input: the venue as rows of seats in physical order. A group of `n` must sit
 * side by side, so a candidate is a window of `n` consecutive seats in one
 * row that are all available and not split by an aisle.
 *
 * Algorithm (O(S log k) for S seats, k suggestions):
 *   1. Price range: one pass over the available seats gives min/max price, so
 *      price scores are normalised against what is actually on sale.
 *   2. Sliding window per row: walk the row once keeping the start of the
 *      current run of usable seats and a running price sum (add the seat that
 *      enters, subtract the one that leaves). Every position where the run is
 *      at least `n` long closes one window, scored in O(1).
 *   3. Top-k: the best window of each row goes through a min-heap of size k
 *      (`pushPop`), so only the k best rows are kept, without sorting all of
 *      them. One suggestion per row keeps the choices genuinely different
 *      instead of the same block shifted by one seat.
 *
 * Scoring (each component in [0, 1], higher is better, combined by weights):
 *   - centrality: how close the middle of the block is to the middle of the row;
 *   - front:      1 - row depth (0 = best row, 1 = worst), given by the caller
 *                 because "best row" depends on the layout;
 *   - price:      1 for the cheapest seats on sale, 0 for the dearest;
 *   - orphans:    a penalty for each single free seat the block would strand
 *                 next to it, which is very hard to sell later.
 */

export interface CandidateSeat {
  id: string;
  /** Free and allowed by the buyer's filters. */
  available: boolean;
  /** Minor units. */
  price: number;
  /** An aisle (or any gap) separates this seat from the previous one in the row. */
  aisleBefore?: boolean;
}

export interface CandidateRow {
  /** Caller's identifier, returned with each suggestion (e.g. `ORC-B`). */
  key: string;
  /** 0 = most desirable row, 1 = least; values are clamped to [0, 1]. */
  depth: number;
  /** Seats in physical order, left to right. */
  seats: readonly CandidateSeat[];
}

export interface ScoreWeights {
  centrality: number;
  front: number;
  price: number;
  /** Subtracted once per stranded single seat (0, 1 or 2 per block). */
  orphanPenalty: number;
}

export const DEFAULT_SCORE_WEIGHTS: Readonly<ScoreWeights> = Object.freeze({
  centrality: 0.4,
  front: 0.35,
  price: 0.25,
  orphanPenalty: 0.15,
});

export interface BestSeatsOptions {
  /** How many suggestions to return; default 3. */
  limit?: number;
  weights?: Partial<ScoreWeights>;
}

export interface ScoreBreakdown {
  centrality: number;
  front: number;
  price: number;
  orphans: number;
}

export interface SeatBlock {
  rowKey: string;
  seatIds: string[];
  /** Index of the first seat within the row. */
  start: number;
  /** Sum of seat prices, minor units. */
  total: number;
  /** Weighted score, rounded to 4 decimals; higher is better. */
  score: number;
  breakdown: ScoreBreakdown;
}

interface RankedBlock extends SeatBlock {
  rowIndex: number;
}

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

function validate(groupSize: number, limit: number, weights: ScoreWeights): void {
  if (!Number.isInteger(groupSize) || groupSize < 1) {
    throw new RangeError(`groupSize must be a positive integer, got ${groupSize}`);
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`limit must be a positive integer, got ${limit}`);
  }
  for (const [name, value] of Object.entries(weights)) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`weight ${name} must be a non-negative number, got ${value}`);
    }
  }
}

function priceRange(rows: readonly CandidateRow[]): { min: number; span: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    for (const seat of row.seats) {
      if (!seat.available) continue;
      if (seat.price < min) min = seat.price;
      if (seat.price > max) max = seat.price;
    }
  }
  return min === Number.POSITIVE_INFINITY ? { min: 0, span: 0 } : { min, span: max - min };
}

/**
 * Would taking `[start, end)` strand a single free seat right next to it?
 * The neighbour counts only when no aisle separates it from the block, and
 * it is stranded when its other side is the row end, an aisle or a taken seat.
 */
function strandedNeighbours(seats: readonly CandidateSeat[], start: number, end: number): number {
  let count = 0;
  const left = seats[start - 1];
  if (left?.available && !seats[start]!.aisleBefore) {
    const beyond = seats[start - 2];
    if (!beyond?.available || left.aisleBefore) count += 1;
  }
  const right = seats[end];
  if (right?.available && !right.aisleBefore) {
    const beyond = seats[end + 1];
    if (!beyond?.available || beyond.aisleBefore) count += 1;
  }
  return count;
}

export function findBestSeats(
  rows: readonly CandidateRow[],
  groupSize: number,
  options: BestSeatsOptions = {},
): SeatBlock[] {
  const limit = options.limit ?? 3;
  const weights: ScoreWeights = { ...DEFAULT_SCORE_WEIGHTS, ...options.weights };
  validate(groupSize, limit, weights);

  const positive = weights.centrality + weights.front + weights.price;
  const prices = priceRange(rows);

  const score = (
    row: CandidateRow,
    start: number,
    total: number,
  ): { score: number; breakdown: ScoreBreakdown } => {
    const length = row.seats.length;
    const rowMiddle = (length - 1) / 2;
    const blockMiddle = start + (groupSize - 1) / 2;
    const centrality = rowMiddle === 0 ? 1 : 1 - Math.abs(blockMiddle - rowMiddle) / rowMiddle;
    const front = 1 - clamp01(row.depth);
    const average = total / groupSize;
    const price = prices.span === 0 ? 1 : 1 - (average - prices.min) / prices.span;
    const orphans = strandedNeighbours(row.seats, start, start + groupSize);

    const weighted =
      positive === 0
        ? 0
        : (weights.centrality * centrality + weights.front * front + weights.price * price) /
          positive;
    return {
      score: round4(weighted - weights.orphanPenalty * orphans),
      breakdown: {
        centrality: round4(centrality),
        front: round4(front),
        price: round4(price),
        orphans,
      },
    };
  };

  // Worst suggestion on top, so `pushPop` drops it when a better one arrives.
  // Ties go to the cheaper block, then to the row listed first.
  const worstFirst: Comparator<RankedBlock> = withTieBreaker<RankedBlock>(
    ascendingBy((block) => block.score),
    descendingBy((block) => block.total),
    descendingBy((block) => block.rowIndex),
  );
  const best = new MinHeap(worstFirst);

  for (const [rowIndex, row] of rows.entries()) {
    const seats = row.seats;
    let rowBest: RankedBlock | null = null;
    let runStart = 0;
    let windowSum = 0;

    for (let i = 0; i < seats.length; i += 1) {
      const seat = seats[i]!;
      if (!seat.available) {
        runStart = i + 1;
        windowSum = 0;
        continue;
      }
      if (seat.aisleBefore) {
        // An aisle: a new run starts at this seat.
        runStart = i;
        windowSum = 0;
      }
      windowSum += seat.price;
      if (i - runStart + 1 > groupSize) windowSum -= seats[i - groupSize]!.price;
      if (i - runStart + 1 < groupSize) continue;

      const start = i - groupSize + 1;
      const { score: value, breakdown } = score(row, start, windowSum);
      if (rowBest === null || value > rowBest.score) {
        rowBest = {
          rowIndex,
          rowKey: row.key,
          seatIds: [],
          start,
          total: windowSum,
          score: value,
          breakdown,
        };
      }
    }

    if (rowBest === null) continue;
    if (best.size < limit) best.push(rowBest);
    else best.pushPop(rowBest);
  }

  return best
    .drain()
    .reverse()
    .map(({ rowIndex, ...block }) => ({
      ...block,
      seatIds: rows[rowIndex]!.seats.slice(block.start, block.start + groupSize).map((s) => s.id),
    }));
}
