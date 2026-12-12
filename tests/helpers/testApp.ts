import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { LruCache } from '../../src/algorithms/lruCache.js';
import { authenticate, optionalAuthenticate } from '../../src/middleware/authenticate.js';
import { rateLimiter } from '../../src/middleware/rateLimit.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { BookingController } from '../../src/modules/bookings/booking.controller.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import { PricingService } from '../../src/modules/pricing/pricing.service.js';
import { BestSeatsService } from '../../src/modules/seating/bestSeats.service.js';
import { SeatingController } from '../../src/modules/seating/seating.controller.js';
import { WaitlistController } from '../../src/modules/waitlist/waitlist.controller.js';
import { WaitlistService } from '../../src/modules/waitlist/waitlist.service.js';
import { WaitlistPromoter } from '../../src/modules/waitlist/WaitlistPromoter.js';
import type { BookingEventMap } from '../../src/modules/bookings/booking.events.js';
import { DomainEventBus } from '../../src/shared/events/DomainEventBus.js';
import { CheckInService } from '../../src/modules/tickets/checkIn.service.js';
import { TicketCodec } from '../../src/modules/tickets/security/TicketCodec.js';
import {
  CheckInController,
  TicketController,
} from '../../src/modules/tickets/ticket.controller.js';
import type { TicketEventMap } from '../../src/modules/tickets/ticket.events.js';
import { TicketService } from '../../src/modules/tickets/ticket.service.js';
import { TicketIssuer } from '../../src/modules/tickets/TicketIssuer.js';
import { fakeQr, InMemoryTicketRepository, TICKET_SECRET } from './ticketFakes.js';
import { NotificationController } from '../../src/modules/notifications/notification.controller.js';
import { NotificationService } from '../../src/modules/notifications/notification.service.js';
import { NotificationDispatcher } from '../../src/modules/notifications/NotificationDispatcher.js';
import type { WaitlistEventMap } from '../../src/modules/waitlist/waitlist.events.js';
import { InMemoryNotificationRepository, RecordingBroadcaster } from './notificationFakes.js';
import { InMemoryWaitlistRepository } from './waitlistFakes.js';
import { EventController } from '../../src/modules/events/event.controller.js';
import { EventService } from '../../src/modules/events/event.service.js';
import type { EventDetails } from '../../src/modules/events/event.types.js';
import { HealthController } from '../../src/modules/health/health.controller.js';
import { HealthService } from '../../src/modules/health/health.service.js';
import { UserController } from '../../src/modules/users/user.controller.js';
import { UserService } from '../../src/modules/users/user.service.js';
import { SeatLayoutFactory } from '../../src/modules/venues/layouts/SeatLayoutFactory.js';
import { VenueController } from '../../src/modules/venues/venue.controller.js';
import { VenueService } from '../../src/modules/venues/venue.service.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { type AuthFixture, buildAuthFixture } from './auth.js';
import { InMemoryBookingRepository, InMemorySeatLockRepository } from './bookingFakes.js';
import { HOLD_POLICY } from './catalog.js';
import { InMemoryEventRepository, InMemoryVenueRepository } from './catalogFakes.js';
import { FakeDatabase, fixedClock } from './fakes.js';

export interface TestApp {
  app: Express;
  database: FakeDatabase;
  auth: AuthFixture;
  catalog: CatalogFixture;
  booking: BookingFixture;
  waitlist: WaitlistFixture;
  events: DomainEventBus<AppEvents>;
  tickets: TicketFixture;
  notifications: NotificationFixture;
}

export type AppEvents = BookingEventMap & TicketEventMap & WaitlistEventMap;

export interface NotificationFixture {
  notifications: InMemoryNotificationRepository;
  realtime: RecordingBroadcaster;
  service: NotificationService;
}

export interface TicketFixture {
  tickets: InMemoryTicketRepository;
  codec: TicketCodec;
  service: TicketService;
  checkIn: CheckInService;
}

export const CHECK_IN_OPENS_BEFORE_MS = 6 * 60 * 60 * 1_000;

export interface WaitlistFixture {
  entries: InMemoryWaitlistRepository;
  service: WaitlistService;
}

export const WAITLIST_OFFER_TTL_MS = 30 * 60 * 1_000;

export interface BookingFixture {
  bookings: InMemoryBookingRepository;
  locks: InMemorySeatLockRepository;
  service: BookingService;
}

export interface CatalogFixture {
  venues: InMemoryVenueRepository;
  events: InMemoryEventRepository;
  cache: LruCache<string, EventDetails>;
}

export interface TestAppOptions {
  credentialRateLimit?: number;
}

/** Builds the real Express app wired with in-memory fakes. */
export function buildTestApp(options: TestAppOptions = {}): TestApp {
  const database = new FakeDatabase();
  const healthService = new HealthService(database, fixedClock(), 50);
  const auth = buildAuthFixture();
  const catalog: CatalogFixture = {
    venues: new InMemoryVenueRepository(),
    events: new InMemoryEventRepository(),
    cache: new LruCache<string, EventDetails>({ capacity: 50 }),
  };
  const logger = createLogger({ level: 'silent', pretty: false });
  const events = new DomainEventBus<AppEvents>();
  const bookings = new InMemoryBookingRepository();
  const locks = new InMemorySeatLockRepository();
  const pricing = new PricingService(catalog.events, locks, auth.clock);
  const booking: BookingFixture = {
    bookings,
    locks,
    service: new BookingService(
      bookings,
      locks,
      catalog.events,
      catalog.venues,
      pricing,
      auth.clock,
      HOLD_POLICY,
      events,
    ),
  };
  const waitlistEntries = new InMemoryWaitlistRepository();
  const waitlist: WaitlistFixture = {
    entries: waitlistEntries,
    service: new WaitlistService(
      waitlistEntries,
      catalog.events,
      locks,
      auth.clock,
      {
        offerTtlMs: WAITLIST_OFFER_TTL_MS,
        maxQuantity: HOLD_POLICY.maxSeatsPerHold,
      },
      events,
    ),
  };
  new WaitlistPromoter(waitlist.service, logger).subscribe(events);
  const ticketRepository = new InMemoryTicketRepository();
  const codec = new TicketCodec(TICKET_SECRET);
  const tickets: TicketFixture = {
    tickets: ticketRepository,
    codec,
    service: new TicketService(ticketRepository, bookings, codec, fakeQr, auth.clock, events),
    checkIn: new CheckInService(
      ticketRepository,
      catalog.events,
      codec,
      auth.clock,
      { opensBeforeMs: CHECK_IN_OPENS_BEFORE_MS },
      events,
    ),
  };
  new TicketIssuer(tickets.service).subscribe(events);
  const notificationRepository = new InMemoryNotificationRepository();
  const realtime = new RecordingBroadcaster();
  const notifications: NotificationFixture = {
    notifications: notificationRepository,
    realtime,
    service: new NotificationService(notificationRepository, realtime, auth.clock),
  };
  new NotificationDispatcher(notifications.service).subscribe(events);
  const bestSeats = new BestSeatsService(
    catalog.events,
    catalog.venues,
    locks,
    pricing,
    auth.clock,
    HOLD_POLICY.maxSeatsPerHold,
  );
  const app = createApp({
    logger,
    corsOrigins: ['http://localhost:4200'],
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(auth.service, {
        secure: false,
        sameSite: 'strict',
        path: '/api/v1/auth',
      }),
      users: new UserController(new UserService(auth.users)),
      venues: new VenueController(
        new VenueService(catalog.venues, new SeatLayoutFactory(), catalog.events),
      ),
      events: new EventController(
        new EventService(catalog.events, catalog.venues, auth.clock, catalog.cache),
      ),
      bookings: new BookingController(booking.service, auth.clock),
      seating: new SeatingController(bestSeats, pricing),
      waitlist: new WaitlistController(waitlist.service),
      tickets: new TicketController(tickets.service),
      checkIn: new CheckInController(tickets.checkIn),
      notifications: new NotificationController(notifications.service),
    },
    guards: {
      authenticate: authenticate(auth.accessTokens),
      optionalAuthenticate: optionalAuthenticate(auth.accessTokens),
      credentialRateLimit: rateLimiter({
        windowMs: 60_000,
        limit: options.credentialRateLimit ?? 1_000,
      }),
    },
  });
  return { app, database, auth, catalog, booking, waitlist, events, tickets, notifications };
}
