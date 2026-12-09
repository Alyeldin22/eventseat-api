import { type FlatLayoutConfig, LayoutType, SeatCategory, type Section } from '../venue.types.js';
import { makeSeat, type SeatLayoutBuilder } from './SeatLayoutBuilder.js';
import { rowLabel } from './rowLabel.js';

const AISLE_WIDTH = 1;

/**
 * A rectangular floor (conference hall, club): a straight grid with optional
 * aisles. The two outer seats of the front row are ACCESSIBLE.
 */
export class FlatLayoutBuilder implements SeatLayoutBuilder<FlatLayoutConfig> {
  readonly type = LayoutType.FLAT;

  build(config: FlatLayoutConfig): Section[] {
    const code = 'FLR';
    const rows = Array.from({ length: config.rows }, (_, r) => {
      const label = rowLabel(r);
      const seats = Array.from({ length: config.seatsPerRow }, (_, s) => {
        const number = s + 1;
        const aisles = config.aisleEvery > 0 ? Math.floor(s / config.aisleEvery) : 0;
        const accessible = r === 0 && (s === 0 || s === config.seatsPerRow - 1);
        return makeSeat(
          code,
          label,
          number,
          accessible ? SeatCategory.ACCESSIBLE : SeatCategory.STANDARD,
          s + aisles * AISLE_WIDTH,
          r,
        );
      });
      return { label, seats };
    });

    return [{ code, kind: 'FLOOR', index: 1, name: 'Floor', rows }];
  }
}
