import {
  LayoutType,
  SeatCategory,
  type Section,
  type StadiumLayoutConfig,
} from '../venue.types.js';
import { makeSeat, type SeatLayoutBuilder } from './SeatLayoutBuilder.js';
import { rowLabel } from './rowLabel.js';

/** Distance from the centre of the field to the first row. */
const FIELD_RADIUS = 30;
/** Fraction of each stand's arc used by seats; the rest is a gangway between stands. */
const ARC_FILL = 0.85;

/**
 * Bowl stadium: `stands` sections spaced evenly around an oval field, each a
 * block of rows that grow further from the pitch. Seats are placed in polar
 * coordinates so the client can draw the bowl as-is. Stands listed in
 * `vipStands` are VIP; the front-row ends of every stand are ACCESSIBLE.
 */
export class StadiumLayoutBuilder implements SeatLayoutBuilder<StadiumLayoutConfig> {
  readonly type = LayoutType.STADIUM;

  build(config: StadiumLayoutConfig): Section[] {
    const arc = (2 * Math.PI) / config.stands;
    const vip = new Set(config.vipStands);

    return Array.from({ length: config.stands }, (_, s) => {
      const standNumber = s + 1;
      const code = `S${standNumber}`;
      const centreAngle = s * arc - Math.PI / 2; // stand 1 is at the top of the map
      const rows = Array.from({ length: config.rowsPerStand }, (_, r) => {
        const label = rowLabel(r);
        const radius = FIELD_RADIUS + r;
        const seats = Array.from({ length: config.seatsPerRow }, (_, i) => {
          const t = config.seatsPerRow === 1 ? 0.5 : i / (config.seatsPerRow - 1);
          const angle = centreAngle + (t - 0.5) * arc * ARC_FILL;
          const isFrontEnd = r === 0 && (i === 0 || i === config.seatsPerRow - 1);
          const category = isFrontEnd
            ? SeatCategory.ACCESSIBLE
            : vip.has(standNumber)
              ? SeatCategory.VIP
              : SeatCategory.STANDARD;
          // The field is an oval: stretch horizontally.
          return makeSeat(
            code,
            label,
            i + 1,
            category,
            radius * 1.4 * Math.cos(angle),
            radius * Math.sin(angle),
          );
        });
        return { label, seats };
      });
      return { code, kind: 'STAND', index: standNumber, name: `Stand ${standNumber}`, rows };
    });
  }
}
