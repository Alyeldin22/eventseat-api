import {
  LayoutType,
  SeatCategory,
  type Section,
  type SectionKind,
  type TheaterLayoutConfig,
} from '../venue.types.js';
import { makeSeat, type SeatLayoutBuilder } from './SeatLayoutBuilder.js';
import { rowLabel } from './rowLabel.js';

/** How far the edges of a row bend towards the stage. */
const CURVE = 0.004;
/** Empty space between the orchestra and the balcony on the map. */
const BALCONY_GAP = 2;

/**
 * Proscenium theatre: an orchestra in front of the stage and an optional
 * balcony above/behind it. Rows widen towards the back and curve around the
 * stage; every row is centred on x = 0. Front rows are PREMIUM, the balcony's
 * first row is VIP (best sight lines), and the aisle seats of the last
 * orchestra row are ACCESSIBLE (step-free access from the rear doors).
 */
export class TheaterLayoutBuilder implements SeatLayoutBuilder<TheaterLayoutConfig> {
  readonly type = LayoutType.THEATER;

  build(config: TheaterLayoutConfig): Section[] {
    const sections: Section[] = [
      this.section('ORC', 'ORCHESTRA', 'Orchestra', config, 0, config.orchestraRows, 0),
    ];
    if (config.balconyRows > 0) {
      sections.push(
        this.section(
          'BAL',
          'BALCONY',
          'Balcony',
          config,
          config.orchestraRows,
          config.balconyRows,
          config.orchestraRows + BALCONY_GAP,
        ),
      );
    }
    return sections;
  }

  private section(
    code: string,
    kind: SectionKind,
    name: string,
    config: TheaterLayoutConfig,
    firstRowIndex: number,
    rowCount: number,
    yOffset: number,
  ): Section {
    const rows = Array.from({ length: rowCount }, (_, r) => {
      const label = rowLabel(firstRowIndex + r);
      const seatCount = config.seatsPerRow + (firstRowIndex + r) * config.rowWidening;
      const centre = (seatCount - 1) / 2;
      const seats = Array.from({ length: seatCount }, (_, s) => {
        const x = s - centre;
        const category = this.categoryFor(kind, config, r, rowCount, s, seatCount);
        return makeSeat(code, label, s + 1, category, x, yOffset + r - CURVE * x * x);
      });
      return { label, seats };
    });
    return { code, kind, index: 1, name, rows };
  }

  private categoryFor(
    kind: SectionKind,
    config: TheaterLayoutConfig,
    row: number,
    rowCount: number,
    seat: number,
    seatCount: number,
  ): SeatCategory {
    if (kind === 'BALCONY') {
      return row === 0 ? SeatCategory.VIP : SeatCategory.STANDARD;
    }
    const isLastRow = row === rowCount - 1;
    const isAisleSeat = seat === 0 || seat === seatCount - 1;
    if (isLastRow && isAisleSeat) return SeatCategory.ACCESSIBLE;
    if (row < config.premiumRows) return SeatCategory.PREMIUM;
    return SeatCategory.STANDARD;
  }
}
