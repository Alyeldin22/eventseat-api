import { type RequestHandler, Router } from 'express';
import type { BookingController } from './modules/bookings/booking.controller.js';
import { bookingRoutes } from './modules/bookings/booking.routes.js';
import type { AuthController } from './modules/auth/auth.controller.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import type { EventController } from './modules/events/event.controller.js';
import { eventRoutes } from './modules/events/event.routes.js';
import type { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';
import type { SeatingController } from './modules/seating/seating.controller.js';
import type { WaitlistController } from './modules/waitlist/waitlist.controller.js';
import { waitlistRoutes } from './modules/waitlist/waitlist.routes.js';
import type { CheckInController, TicketController } from './modules/tickets/ticket.controller.js';
import { checkInRoutes, ticketRoutes } from './modules/tickets/ticket.routes.js';
import type { NotificationController } from './modules/notifications/notification.controller.js';
import { notificationRoutes } from './modules/notifications/notification.routes.js';
import type { UserController } from './modules/users/user.controller.js';
import { userRoutes } from './modules/users/user.routes.js';
import type { VenueController } from './modules/venues/venue.controller.js';
import { venueRoutes } from './modules/venues/venue.routes.js';

export interface Controllers {
  health: HealthController;
  auth: AuthController;
  users: UserController;
  venues: VenueController;
  events: EventController;
  bookings: BookingController;
  seating: SeatingController;
  waitlist: WaitlistController;
  tickets: TicketController;
  checkIn: CheckInController;
  notifications: NotificationController;
}

export interface Guards {
  /** Verifies the bearer access token. */
  authenticate: RequestHandler;
  /** Identifies the caller when a token is sent; lets anonymous requests through. */
  optionalAuthenticate: RequestHandler;
  /** Brute-force protection for login / register. */
  credentialRateLimit: RequestHandler;
}

/** Versioned API router. Each feature module contributes its own sub-router. */
export function apiRouter(controllers: Controllers, guards: Guards): Router {
  const router = Router();
  router.use('/health', healthRoutes(controllers.health));
  router.use('/auth', authRoutes(controllers.auth, guards));
  router.use('/users', userRoutes(controllers.users, guards.authenticate));
  router.use('/venues', venueRoutes(controllers.venues, guards));
  router.get('/events/:id/seats', guards.optionalAuthenticate, controllers.bookings.availability);
  router.get('/events/:id/pricing', guards.optionalAuthenticate, controllers.seating.prices);
  router.get('/events/:id/best-seats', guards.optionalAuthenticate, controllers.seating.suggest);
  router.use('/events/:id/waitlist', waitlistRoutes(controllers.waitlist, guards));
  router.use('/events/:id/check-in', checkInRoutes(controllers.checkIn, guards));
  router.use('/events', eventRoutes(controllers.events, guards));
  router.get('/bookings/:id/tickets', guards.authenticate, controllers.tickets.forBooking);
  router.use('/bookings', bookingRoutes(controllers.bookings, guards));
  router.use('/tickets', ticketRoutes(controllers.tickets, guards));
  router.use('/notifications', notificationRoutes(controllers.notifications, guards));
  return router;
}
