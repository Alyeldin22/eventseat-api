import { AppError } from '../../../shared/errors/index.js';
import type { LayoutConfig, LayoutType, VenueLayout } from '../venue.types.js';
import { FlatLayoutBuilder } from './FlatLayoutBuilder.js';
import type { SeatLayoutBuilder } from './SeatLayoutBuilder.js';
import { StadiumLayoutBuilder } from './StadiumLayoutBuilder.js';
import { TheaterLayoutBuilder } from './TheaterLayoutBuilder.js';

/** Hard ceiling so one venue document stays far below MongoDB's 16 MB limit. */
export const MAX_VENUE_CAPACITY = 60_000;

/**
 * Factory for seat maps. Callers hand over a layout configuration and get back
 * sections, rows and seats without knowing which builder produced them.
 * Builders are looked up by layout type, so adding a new layout (an arena, a
 * cabaret) means registering one more builder; no caller changes.
 */
export class SeatLayoutFactory {
  private readonly builders = new Map<LayoutType, SeatLayoutBuilder>();

  constructor(
    builders: readonly SeatLayoutBuilder[] = [
      new TheaterLayoutBuilder(),
      new StadiumLayoutBuilder(),
      new FlatLayoutBuilder(),
    ],
  ) {
    for (const builder of builders) this.register(builder);
  }

  register(builder: SeatLayoutBuilder): void {
    this.builders.set(builder.type, builder);
  }

  supports(type: LayoutType): boolean {
    return this.builders.has(type);
  }

  create(config: LayoutConfig): VenueLayout {
    const builder = this.builders.get(config.type);
    if (!builder) {
      throw new Error(`No seat layout builder registered for '${config.type}'`);
    }
    const sections = builder.build(config);
    const capacity = sections.reduce(
      (total, section) => total + section.rows.reduce((sum, row) => sum + row.seats.length, 0),
      0,
    );
    if (capacity > MAX_VENUE_CAPACITY) {
      throw AppError.validation(
        [
          {
            path: 'layout',
            code: 'too_big',
            message: `Layout has ${capacity} seats; the maximum is ${MAX_VENUE_CAPACITY}`,
          },
        ],
        'Venue layout is too large',
      );
    }
    return { sections, capacity };
  }
}
