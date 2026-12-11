import type { ScoreBreakdown } from '../../algorithms/bestSeats.js';
import type { BookedSeat } from '../bookings/booking.types.js';
import type { Currency } from '../events/event.types.js';

/** One seat of a suggestion; same shape as a booked seat so the client can reuse its labels. */
export type SuggestedSeat = BookedSeat;

export interface SeatSuggestion {
  seats: SuggestedSeat[];
  /** Minor units, at the prices quoted with the suggestion. */
  total: number;
  /** Higher is better; the breakdown explains it. */
  score: number;
  breakdown: ScoreBreakdown;
}

export interface BestSeatsResult {
  eventId: string;
  quantity: number;
  currency: Currency;
  /** Best first; empty when no block of `quantity` adjacent seats is free. */
  suggestions: SeatSuggestion[];
  quotedAt: string;
}
