import type { AppDependencies } from './app.js';
import type { Env } from './config/env.js';
import { MongoConnection } from './infrastructure/database/MongoConnection.js';
import { LruCache } from './algorithms/lruCache.js';
import { authenticate, optionalAuthenticate } from './middleware/authenticate.js';
import { rateLimiter } from './middleware/rateLimit.js';
import type { BookingEventMap } from './modules/bookings/booking.events.js';
import { BookingController } from './modules/bookings/booking.controller.js';
import { BookingService } from './modules/bookings/booking.service.js';
import { HoldExpiryJob } from './modules/bookings/HoldExpiryJob.js';
import { MongoBookingRepository } from './modules/bookings/persistence/MongoBookingRepository.js';
import { MongoSeatLockRepository } from './modules/bookings/persistence/MongoSeatLockRepository.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { MongoRefreshTokenRepository } from './modules/auth/persistence/MongoRefreshTokenRepository.js';
import { AccessTokenService } from './modules/auth/security/AccessTokenService.js';
import {
  type PasswordHasher,
  ScryptPasswordHasher,
} from './modules/auth/security/PasswordHasher.js';
import { EventController } from './modules/events/event.controller.js';
import { EventService } from './modules/events/event.service.js';
import type { EventDetails } from './modules/events/event.types.js';
import { MongoEventRepository } from './modules/events/persistence/MongoEventRepository.js';
import { PricingService } from './modules/pricing/pricing.service.js';
import { BestSeatsService } from './modules/seating/bestSeats.service.js';
import { SeatingController } from './modules/seating/seating.controller.js';
import { MongoWaitlistRepository } from './modules/waitlist/persistence/MongoWaitlistRepository.js';
import { WaitlistController } from './modules/waitlist/waitlist.controller.js';
import { WaitlistService } from './modules/waitlist/waitlist.service.js';
import { WaitlistPromoter } from './modules/waitlist/WaitlistPromoter.js';
import { MongoNotificationRepository } from './modules/notifications/persistence/MongoNotificationRepository.js';
import { NotificationController } from './modules/notifications/notification.controller.js';
import { NotificationService } from './modules/notifications/notification.service.js';
import { NotificationDispatcher } from './modules/notifications/NotificationDispatcher.js';
import type { WaitlistEventMap } from './modules/waitlist/waitlist.events.js';
import { CheckInService } from './modules/tickets/checkIn.service.js';
import { MongoTicketRepository } from './modules/tickets/persistence/MongoTicketRepository.js';
import { TicketCodec } from './modules/tickets/security/TicketCodec.js';
import { CheckInController, TicketController } from './modules/tickets/ticket.controller.js';
import type { TicketEventMap } from './modules/tickets/ticket.events.js';
import { TicketService } from './modules/tickets/ticket.service.js';
import { TicketIssuer } from './modules/tickets/TicketIssuer.js';
import { QrCodeRenderer } from './modules/tickets/TicketQrRenderer.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService } from './modules/health/health.service.js';
import { MongoUserRepository } from './modules/users/persistence/MongoUserRepository.js';
import { UserController } from './modules/users/user.controller.js';
import { UserService } from './modules/users/user.service.js';
import { SeatLayoutFactory } from './modules/venues/layouts/SeatLayoutFactory.js';
import { MongoVenueRepository } from './modules/venues/persistence/MongoVenueRepository.js';
import { VenueController } from './modules/venues/venue.controller.js';
import { VenueService } from './modules/venues/venue.service.js';
import { SeatStatusBroadcaster } from './realtime/SeatStatusBroadcaster.js';
import { SocketGateway } from './realtime/SocketGateway.js';
import { DomainEventBus } from './shared/events/DomainEventBus.js';
import { createLogger } from './shared/logger/logger.js';
import { type Clock, systemClock } from './shared/time/clock.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const HOUR_MS = 60 * 60 * 1_000;
const MINUTE_MS = 60 * 1_000;
const FIFTEEN_MINUTES_MS = 15 * MINUTE_MS;
const HOLD_SWEEP_BATCH_SIZE = 200;

/** Every domain event in the app; each service publishes only its own slice. */
export type DomainEvents = BookingEventMap & TicketEventMap & WaitlistEventMap;

/**
 * Seams for end-to-end tests that run the real wiring against a real database:
 * a controllable clock, and a cheaper password hasher. Production passes nothing.
 */
export interface ContainerOverrides {
  clock?: Clock;
  passwordHasher?: PasswordHasher;
}

export interface Container extends AppDependencies {
  env: Env;
  database: MongoConnection;
  realtime: SocketGateway;
  jobs: {
    holdExpiry: HoldExpiryJob;
  };
}

/**
 * Composition root: the only place that knows concrete implementations.
 * Everything else receives its collaborators through constructors.
 */
export function createContainer(env: Env, overrides: ContainerOverrides = {}): Container {
  const clock = overrides.clock ?? systemClock;
  const logger = createLogger({
    level: env.LOG_LEVEL,
    pretty: env.NODE_ENV === 'development',
  });

  const database = MongoConnection.getInstance({
    uri: env.MONGODB_URI,
    logger,
    autoIndex: env.NODE_ENV !== 'production',
  });

  const healthService = new HealthService(database, clock);
  const domainEvents = new DomainEventBus<DomainEvents>((error, type) => {
    logger.warn({ err: error, event: type }, 'domain event observer failed');
  });

  const userRepository = new MongoUserRepository();
  const accessTokens = new AccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  });
  const authService = new AuthService(
    userRepository,
    new MongoRefreshTokenRepository(),
    overrides.passwordHasher ?? new ScryptPasswordHasher(),
    accessTokens,
    clock,
    { refreshTokenTtlMs: env.REFRESH_TOKEN_TTL_DAYS * DAY_MS },
  );

  const venueRepository = new MongoVenueRepository();
  const eventRepository = new MongoEventRepository();
  const venueService = new VenueService(venueRepository, new SeatLayoutFactory(), eventRepository);
  const eventDetailsCache = new LruCache<string, EventDetails>({
    capacity: env.EVENT_CACHE_SIZE,
    ttlMs: env.EVENT_CACHE_TTL_SECONDS * 1_000,
  });
  const eventService = new EventService(eventRepository, venueRepository, clock, eventDetailsCache);

  const seatLockRepository = new MongoSeatLockRepository();
  const bookingRepository = new MongoBookingRepository();
  const pricingService = new PricingService(eventRepository, seatLockRepository, clock);
  const bookingService = new BookingService(
    bookingRepository,
    seatLockRepository,
    eventRepository,
    venueRepository,
    pricingService,
    clock,
    {
      holdTtlMs: env.HOLD_TTL_SECONDS * 1_000,
      maxSeatsPerHold: env.HOLD_MAX_SEATS,
      cancellationCutoffMs: env.BOOKING_CANCELLATION_CUTOFF_HOURS * HOUR_MS,
    },
    domainEvents,
  );
  const waitlistService = new WaitlistService(
    new MongoWaitlistRepository(),
    eventRepository,
    seatLockRepository,
    clock,
    { offerTtlMs: env.WAITLIST_OFFER_TTL_MINUTES * MINUTE_MS, maxQuantity: env.HOLD_MAX_SEATS },
    domainEvents,
  );
  const ticketRepository = new MongoTicketRepository();
  const ticketCodec = new TicketCodec(env.TICKET_SIGNING_SECRET);
  const ticketService = new TicketService(
    ticketRepository,
    bookingRepository,
    ticketCodec,
    new QrCodeRenderer(),
    clock,
    domainEvents,
  );
  const checkInService = new CheckInService(
    ticketRepository,
    eventRepository,
    ticketCodec,
    clock,
    { opensBeforeMs: env.CHECK_IN_OPENS_HOURS_BEFORE * HOUR_MS },
    domainEvents,
  );
  const realtime = new SocketGateway(accessTokens, logger, { corsOrigins: env.CORS_ORIGINS });

  const notificationService = new NotificationService(
    new MongoNotificationRepository(),
    realtime,
    clock,
  );

  // Observers of domain events (Observer pattern).
  new SeatStatusBroadcaster(realtime).subscribe(domainEvents);
  new WaitlistPromoter(waitlistService, logger).subscribe(domainEvents);
  new TicketIssuer(ticketService).subscribe(domainEvents);
  new NotificationDispatcher(notificationService).subscribe(domainEvents);
  const bestSeatsService = new BestSeatsService(
    eventRepository,
    venueRepository,
    seatLockRepository,
    pricingService,
    clock,
    env.HOLD_MAX_SEATS,
  );
  const holdExpiry = new HoldExpiryJob(bookingService, logger, {
    intervalMs: env.HOLD_SWEEP_INTERVAL_SECONDS * 1_000,
    batchSize: HOLD_SWEEP_BATCH_SIZE,
  });

  return {
    env,
    logger,
    database,
    realtime,
    jobs: { holdExpiry },
    corsOrigins: env.CORS_ORIGINS,
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(authService, {
        secure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
        sameSite: env.COOKIE_SAME_SITE,
        path: '/api/v1/auth',
      }),
      users: new UserController(new UserService(userRepository)),
      venues: new VenueController(venueService),
      events: new EventController(eventService),
      bookings: new BookingController(bookingService, clock),
      seating: new SeatingController(bestSeatsService, pricingService),
      waitlist: new WaitlistController(waitlistService),
      tickets: new TicketController(ticketService),
      checkIn: new CheckInController(checkInService),
      notifications: new NotificationController(notificationService),
    },
    guards: {
      authenticate: authenticate(accessTokens),
      optionalAuthenticate: optionalAuthenticate(accessTokens),
      credentialRateLimit: rateLimiter({
        windowMs: FIFTEEN_MINUTES_MS,
        limit: env.AUTH_RATE_LIMIT_PER_15_MIN,
      }),
    },
  };
}
