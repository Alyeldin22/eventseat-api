import type { AuthPrincipal } from '../../src/modules/auth/auth.types.js';
import type { BookingEventMap } from '../../src/modules/bookings/booking.events.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import type { PublicEvent } from '../../src/modules/events/event.types.js';
import { PricingService } from '../../src/modules/pricing/pricing.service.js';
import { TicketCodec } from '../../src/modules/tickets/security/TicketCodec.js';
import type { TicketEventMap } from '../../src/modules/tickets/ticket.events.js';
import type { WaitlistEventMap } from '../../src/modules/waitlist/waitlist.events.js';
import { TicketService } from '../../src/modules/tickets/ticket.service.js';
import { TicketIssuer } from '../../src/modules/tickets/TicketIssuer.js';
import { DomainEventBus } from '../../src/shared/events/DomainEventBus.js';
import { InMemoryBookingRepository, InMemorySeatLockRepository } from './bookingFakes.js';
import {
  buildCatalog,
  type CatalogServices,
  eventInput,
  HOLD_POLICY,
  organizer,
  smallTheater,
} from './catalog.js';
import { fakeQr, InMemoryTicketRepository, TICKET_SECRET } from './ticketFakes.js';

export type TicketingEvents = BookingEventMap & TicketEventMap & WaitlistEventMap;

export interface Ticketing {
  catalog: CatalogServices;
  bus: DomainEventBus<TicketingEvents>;
  bookings: InMemoryBookingRepository;
  locks: InMemorySeatLockRepository;
  bookingService: BookingService;
  tickets: InMemoryTicketRepository;
  codec: TicketCodec;
  ticketService: TicketService;
  event: PublicEvent;
  /** Holds and checks out seats; returns the booking id. */
  buy(who: AuthPrincipal, seatIds: string[]): Promise<string>;
}

/** Booking + ticketing wired through one event bus, with a published event to sell. */
export async function buildTicketing(
  options: { shortCodes?: () => string } = {},
): Promise<Ticketing> {
  const catalog = buildCatalog();
  const bus = new DomainEventBus<TicketingEvents>();
  const bookings = new InMemoryBookingRepository();
  const locks = new InMemorySeatLockRepository();
  const bookingService = new BookingService(
    bookings,
    locks,
    catalog.events,
    catalog.venues,
    new PricingService(catalog.events, locks, catalog.clock),
    catalog.clock,
    HOLD_POLICY,
    bus,
  );
  const tickets = new InMemoryTicketRepository();
  const codec = new TicketCodec(TICKET_SECRET);
  const ticketService = new TicketService(
    tickets,
    bookings,
    codec,
    fakeQr,
    catalog.clock,
    bus,
    options.shortCodes,
  );
  new TicketIssuer(ticketService).subscribe(bus);

  const venue = await catalog.venueService.create(organizer, {
    name: 'Cairo Opera House',
    city: 'Cairo',
    address: 'Zamalek',
    layout: smallTheater,
  });
  const event = await catalog.eventService.create(organizer, eventInput(venue.id));

  return {
    catalog,
    bus,
    bookings,
    locks,
    bookingService,
    tickets,
    codec,
    ticketService,
    event,
    async buy(who, seatIds) {
      const held = await bookingService.hold(who, { eventId: event.id, seatIds });
      await bookingService.confirm(who, held.id);
      return held.id;
    },
  };
}
