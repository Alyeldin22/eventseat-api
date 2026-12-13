import type { z } from 'zod';
import { updateRoleSchema, loginSchema, registerSchema } from '../modules/auth/auth.schemas.js';
import { REFRESH_COOKIE } from '../modules/auth/auth.controller.js';
import { holdSeatsSchema, listMyBookingsQuerySchema } from '../modules/bookings/booking.schemas.js';
import { BOOKING_ACTIONS, BOOKING_STATUSES } from '../modules/bookings/booking.types.js';
import {
  createEventSchema,
  listEventsQuerySchema,
  listMyEventsQuerySchema,
  updateEventSchema,
} from '../modules/events/event.schemas.js';
import { CURRENCIES, EVENT_CATEGORIES, EVENT_STATUSES } from '../modules/events/event.types.js';
import { listNotificationsQuerySchema } from '../modules/notifications/notification.schemas.js';
import { NOTIFICATION_TYPES } from '../modules/notifications/notification.types.js';
import { pricingStrategySchema } from '../modules/pricing/pricing.schemas.js';
import { bestSeatsQuerySchema } from '../modules/seating/seating.schemas.js';
import { checkInSchema, listMyTicketsQuerySchema } from '../modules/tickets/ticket.schemas.js';
import { TICKET_STATUSES } from '../modules/tickets/ticket.types.js';
import { ROLES } from '../modules/users/user.types.js';
import {
  createVenueSchema,
  layoutConfigSchema,
  listVenuesQuerySchema,
} from '../modules/venues/venue.schemas.js';
import {
  LAYOUT_TYPES,
  SEAT_CATEGORIES,
  SECTION_KINDS,
  type LayoutType,
} from '../modules/venues/venue.types.js';
import { joinWaitlistSchema } from '../modules/waitlist/waitlist.schemas.js';
import { WAITLIST_STATUSES } from '../modules/waitlist/waitlist.types.js';
import { ERROR_HTTP_STATUS, ErrorCode } from '../shared/errors/index.js';
import { type JsonSchema, zodToJsonSchema, zodToQueryParameters } from './jsonSchema.js';

/**
 * OpenAPI 3.1 description of the REST API, served at `/api/docs`.
 *
 * Request bodies and query parameters are generated from the same Zod
 * schemas the controllers validate with; responses are described with the
 * public types' shapes; error responses list the exact `error.code`s an
 * operation can return, grouped by HTTP status.
 */

const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });
const str = { type: 'string' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: 'null' }] });
const enumOf = (values: readonly string[]): JsonSchema => ({ type: 'string', enum: [...values] });
const arrayOf = (items: JsonSchema): JsonSchema => ({ type: 'array', items });
const object = (properties: Record<string, JsonSchema>, optional: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});
const minorUnits = { type: 'integer', minimum: 0, description: 'Money in minor units (cents).' };
const objectId = { type: 'string', pattern: '^[a-f\\d]{24}$' };

const LAYOUT_TYPE_VALUES: readonly LayoutType[] = LAYOUT_TYPES;

const schemas: Record<string, JsonSchema> = {
  ErrorCode: enumOf(Object.values(ErrorCode)),
  Error: object({
    success: { const: false },
    error: object(
      {
        code: ref('ErrorCode'),
        message: str,
        details: { description: 'Machine-readable context, e.g. field errors or seat ids.' },
        requestId: str,
      },
      ['details', 'requestId'],
    ),
  }),
  Pagination: object({ page: int, limit: int, total: int, totalPages: int }),
  User: object({
    id: objectId,
    email: { type: 'string', format: 'email' },
    name: str,
    role: enumOf(ROLES),
    createdAt: dateTime,
  }),
  Session: object({
    user: ref('User'),
    accessToken: { type: 'string', description: 'JWT for the `Authorization: Bearer` header.' },
    expiresIn: { type: 'integer', description: 'Seconds until the access token expires.' },
  }),
  Seat: object({
    id: { type: 'string', example: 'ORC-B-7' },
    number: int,
    category: enumOf(SEAT_CATEGORIES),
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  Section: object({
    code: str,
    kind: enumOf(SECTION_KINDS),
    index: int,
    name: str,
    rows: arrayOf(object({ label: str, seats: arrayOf(ref('Seat')) })),
  }),
  LayoutConfig: zodToJsonSchema(layoutConfigSchema),
  VenueSummary: object({
    id: objectId,
    name: str,
    city: str,
    address: str,
    layoutType: enumOf(LAYOUT_TYPE_VALUES),
    capacity: int,
    ownerId: objectId,
  }),
  Venue: {
    allOf: [
      ref('VenueSummary'),
      object({ layout: ref('LayoutConfig'), sections: arrayOf(ref('Section')) }),
    ],
  },
  VenuePreview: object({ capacity: int, sections: arrayOf(ref('Section')) }),
  PricingStrategy: zodToJsonSchema(pricingStrategySchema),
  Event: object({
    id: objectId,
    title: str,
    description: str,
    category: enumOf(EVENT_CATEGORIES),
    status: enumOf(EVENT_STATUSES),
    organizerId: objectId,
    venue: object({
      id: objectId,
      name: str,
      city: str,
      layoutType: enumOf(LAYOUT_TYPE_VALUES),
      capacity: int,
    }),
    startsAt: dateTime,
    endsAt: dateTime,
    pricing: object({
      currency: enumOf(CURRENCIES),
      tiers: {
        type: 'object',
        propertyNames: enumOf(SEAT_CATEGORIES),
        additionalProperties: minorUnits,
      },
      strategy: ref('PricingStrategy'),
    }),
    priceFrom: minorUnits,
    imageUrl: nullable({ type: 'string', format: 'uri' }),
    tags: arrayOf(str),
    publishedAt: nullable(dateTime),
    createdAt: dateTime,
    updatedAt: dateTime,
  }),
  EventDetails: object({ event: ref('Event'), venue: ref('Venue') }),
  SeatPlace: object({
    seatId: str,
    sectionCode: str,
    sectionName: str,
    sectionKind: enumOf(SECTION_KINDS),
    sectionIndex: int,
    row: str,
    number: int,
    category: enumOf(SEAT_CATEGORIES),
  }),
  BookedSeat: {
    allOf: [ref('SeatPlace'), object({ basePrice: minorUnits, price: minorUnits }, ['basePrice'])],
  },
  EventSnapshot: object({
    id: objectId,
    title: str,
    startsAt: dateTime,
    endsAt: dateTime,
    venueName: str,
    city: str,
  }),
  Booking: object({
    id: objectId,
    userId: objectId,
    event: ref('EventSnapshot'),
    seats: arrayOf(ref('BookedSeat')),
    currency: enumOf(CURRENCIES),
    total: minorUnits,
    status: enumOf(BOOKING_STATUSES),
    heldAt: dateTime,
    expiresAt: dateTime,
    confirmedAt: nullable(dateTime),
    cancelledAt: nullable(dateTime),
    expiredAt: nullable(dateTime),
    actions: {
      ...arrayOf(enumOf(BOOKING_ACTIONS)),
      description: 'What the caller may do next (State pattern on the server).',
    },
    createdAt: dateTime,
    updatedAt: dateTime,
  }),
  SeatAvailability: object({
    eventId: objectId,
    held: arrayOf(str),
    sold: arrayOf(str),
    mine: { ...arrayOf(str), description: "Seats held by the caller (a subset of 'held')." },
  }),
  TierQuote: object({
    category: enumOf(SEAT_CATEGORIES),
    basePrice: minorUnits,
    price: minorUnits,
    adjustments: arrayOf(
      object({
        code: enumOf(['DEMAND', 'EARLY_BIRD', 'LAST_MINUTE']),
        basisPoints: { type: 'integer', description: '+1000 = +10 %' },
      }),
    ),
  }),
  PriceQuote: object({
    eventId: objectId,
    currency: enumOf(CURRENCIES),
    strategy: ref('PricingStrategy'),
    occupancy: { type: 'number', minimum: 0, maximum: 1 },
    quotedAt: dateTime,
    tiers: arrayOf(ref('TierQuote')),
  }),
  BestSeats: object({
    eventId: objectId,
    quantity: int,
    currency: enumOf(CURRENCIES),
    suggestions: arrayOf(
      object({
        seats: arrayOf({ allOf: [ref('SeatPlace'), object({ price: minorUnits })] }),
        total: minorUnits,
        score: { type: 'number' },
        breakdown: object({
          centrality: { type: 'number' },
          front: { type: 'number' },
          price: { type: 'number' },
          orphans: { type: 'number' },
        }),
      }),
    ),
    quotedAt: dateTime,
  }),
  WaitlistEntry: object({
    id: objectId,
    eventId: objectId,
    userId: objectId,
    quantity: int,
    accessible: bool,
    status: enumOf(WAITLIST_STATUSES),
    position: nullable({ type: 'integer', minimum: 1 }),
    joinedAt: dateTime,
    offeredAt: nullable(dateTime),
    offerExpiresAt: nullable(dateTime),
  }),
  Ticket: object({
    id: objectId,
    bookingId: objectId,
    event: ref('EventSnapshot'),
    seat: ref('SeatPlace'),
    shortCode: { type: 'string', example: 'K7Q2M-9XH4T' },
    status: enumOf(TICKET_STATUSES),
    issuedAt: dateTime,
    checkedInAt: nullable(dateTime),
    voidedAt: nullable(dateTime),
  }),
  TicketWithQr: {
    allOf: [
      ref('Ticket'),
      object({
        qrPayload: { type: 'string', example: 'ES1.<ticketId>.<signature>' },
        qrDataUrl: { type: 'string', description: 'data:image/png;base64,...' },
      }),
    ],
  },
  CheckInSummary: object({
    eventId: objectId,
    issued: int,
    checkedIn: int,
    remaining: int,
    voided: int,
    opensAt: dateTime,
    closesAt: dateTime,
  }),
  CheckInResult: object({ ticket: ref('Ticket'), summary: ref('CheckInSummary') }),
  Notification: object({
    id: objectId,
    type: enumOf(NOTIFICATION_TYPES),
    data: {
      type: 'object',
      additionalProperties: { type: ['string', 'number', 'boolean', 'null'] },
      description: 'Plain parameters; the client renders the text in the reader’s language.',
    },
    readAt: nullable(dateTime),
    createdAt: dateTime,
  }),
  Liveness: object({
    status: { const: 'ok' },
    uptimeSeconds: { type: 'number' },
    timestamp: dateTime,
  }),
  Readiness: object({
    status: enumOf(['ready', 'not_ready']),
    checks: object({
      database: object(
        { status: enumOf(['up', 'down']), latencyMs: { type: 'number' }, error: str },
        ['latencyMs', 'error'],
      ),
    }),
    timestamp: dateTime,
  }),
};

type Method = 'get' | 'post' | 'patch' | 'delete';
type Access = 'public' | 'optional' | 'signed-in' | 'organizer' | 'admin';

interface OperationSpec {
  tag: string;
  summary: string;
  description?: string;
  access: Access;
  query?: z.ZodType;
  body?: z.ZodType;
  /** Data schema of the success envelope; omitted for 204. */
  data?: JsonSchema;
  status?: 200 | 201 | 204;
  paginated?: boolean;
  /** Extra `meta` fields besides pagination. */
  meta?: Record<string, JsonSchema>;
  /** Sets or reads the refresh-token cookie. */
  cookie?: 'sets' | 'reads' | 'clears';
  errors?: ErrorCode[];
}

const PATH_PARAM = /\{(\w+)\}/g;

function errorResponses(codes: Iterable<ErrorCode>): Record<string, JsonSchema> {
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of new Set(codes)) {
    const status = ERROR_HTTP_STATUS[code];
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return Object.fromEntries(
    [...byStatus.entries()]
      .sort(([a], [b]) => a - b)
      .map(([status, list]) => [
        String(status),
        {
          description: `\`${list.join('`, `')}\``,
          content: {
            'application/json': {
              schema: {
                allOf: [ref('Error'), object({ error: object({ code: enumOf(list) }) })],
              },
            },
          },
        },
      ]),
  );
}

function operation(path: string, spec: OperationSpec): JsonSchema {
  const pathParams = [...path.matchAll(PATH_PARAM)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: name === 'id' ? objectId : str,
  }));
  const errors: ErrorCode[] = [...(spec.errors ?? [])];
  if (spec.body || spec.query || pathParams.length > 0) errors.push(ErrorCode.VALIDATION_ERROR);
  if (spec.body) errors.push(ErrorCode.MALFORMED_JSON);
  if (spec.access === 'optional' || spec.access === 'signed-in') {
    errors.push(ErrorCode.TOKEN_EXPIRED, ErrorCode.INVALID_TOKEN);
  }
  if (spec.access === 'signed-in' || spec.access === 'organizer' || spec.access === 'admin') {
    errors.push(ErrorCode.UNAUTHORIZED);
  }
  if (spec.access === 'organizer' || spec.access === 'admin') errors.push(ErrorCode.FORBIDDEN);
  errors.push(ErrorCode.INTERNAL_ERROR);

  const status = spec.status ?? 200;
  const meta: Record<string, JsonSchema> = { ...spec.meta };
  if (spec.paginated) meta.pagination = ref('Pagination');
  const envelope = object(
    {
      success: { const: true },
      data: spec.data ?? {},
      ...(Object.keys(meta).length > 0 ? { meta: object(meta) } : {}),
    },
    [],
  );

  const security: JsonSchema[] | undefined =
    spec.access === 'public'
      ? []
      : spec.access === 'optional'
        ? [{}, { bearerAuth: [] }]
        : spec.cookie === 'reads'
          ? [{ refreshCookie: [] }]
          : [{ bearerAuth: [] }];
  const roleNote =
    spec.access === 'organizer'
      ? '\n\nRequires the `ORGANIZER` or `ADMIN` role.'
      : spec.access === 'admin'
        ? '\n\nRequires the `ADMIN` role.'
        : '';
  const cookieNote =
    spec.cookie === 'sets'
      ? `\n\nSets the httpOnly \`${REFRESH_COOKIE}\` refresh cookie (path \`/api/v1/auth\`).`
      : spec.cookie === 'clears'
        ? `\n\nClears the \`${REFRESH_COOKIE}\` cookie.`
        : '';

  return {
    tags: [spec.tag],
    summary: spec.summary,
    ...(spec.description || roleNote || cookieNote
      ? { description: `${spec.description ?? ''}${roleNote}${cookieNote}`.trim() }
      : {}),
    security,
    parameters: [...pathParams, ...(spec.query ? zodToQueryParameters(spec.query) : [])],
    ...(spec.body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: zodToJsonSchema(spec.body) } },
          },
        }
      : {}),
    responses: {
      [String(status)]:
        status === 204
          ? { description: 'No content' }
          : {
              description: status === 201 ? 'Created' : 'OK',
              content: { 'application/json': { schema: envelope } },
            },
      ...errorResponses(errors),
    },
  };
}

/** Every operation of `/api/v1`, keyed by OpenAPI path and method. */
const operations: Record<string, Partial<Record<Method, OperationSpec>>> = {
  '/health/live': {
    get: { tag: 'Health', summary: 'Liveness probe', access: 'public', data: ref('Liveness') },
  },
  '/health/ready': {
    get: {
      tag: 'Health',
      summary: 'Readiness probe (MongoDB ping)',
      access: 'public',
      data: ref('Readiness'),
      errors: [ErrorCode.SERVICE_UNAVAILABLE],
    },
  },
  '/auth/register': {
    post: {
      tag: 'Auth',
      summary: 'Create an attendee or organizer account and sign in',
      access: 'public',
      body: registerSchema,
      data: ref('Session'),
      status: 201,
      cookie: 'sets',
      errors: [ErrorCode.EMAIL_ALREADY_REGISTERED, ErrorCode.TOO_MANY_REQUESTS],
    },
  },
  '/auth/login': {
    post: {
      tag: 'Auth',
      summary: 'Sign in',
      access: 'public',
      body: loginSchema,
      data: ref('Session'),
      cookie: 'sets',
      errors: [ErrorCode.INVALID_CREDENTIALS, ErrorCode.TOO_MANY_REQUESTS],
    },
  },
  '/auth/refresh': {
    post: {
      tag: 'Auth',
      summary: 'Rotate the refresh token and get a new access token',
      description:
        'Each refresh token works once. Presenting a rotated token again revokes the whole token family.',
      access: 'signed-in',
      cookie: 'reads',
      data: ref('Session'),
      errors: [ErrorCode.REFRESH_TOKEN_REUSED],
    },
  },
  '/auth/logout': {
    post: {
      tag: 'Auth',
      summary: 'Revoke the session',
      access: 'public',
      status: 204,
      cookie: 'clears',
    },
  },
  '/auth/me': {
    get: { tag: 'Auth', summary: 'The signed-in user', access: 'signed-in', data: ref('User') },
  },
  '/users/{id}/role': {
    patch: {
      tag: 'Users',
      summary: "Change a user's role",
      access: 'admin',
      body: updateRoleSchema,
      data: ref('User'),
      errors: [ErrorCode.NOT_FOUND, ErrorCode.BAD_REQUEST],
    },
  },
  '/venues': {
    get: {
      tag: 'Venues',
      summary: 'Venue summaries',
      access: 'optional',
      query: listVenuesQuerySchema,
      data: arrayOf(ref('VenueSummary')),
      paginated: true,
    },
    post: {
      tag: 'Venues',
      summary: 'Create a venue; its seat map is generated from the layout (Factory)',
      access: 'organizer',
      body: createVenueSchema,
      data: ref('Venue'),
      status: 201,
    },
  },
  '/venues/preview': {
    post: {
      tag: 'Venues',
      summary: 'Generate a seat map without saving it',
      access: 'organizer',
      body: layoutConfigSchema,
      data: ref('VenuePreview'),
    },
  },
  '/venues/{id}': {
    get: {
      tag: 'Venues',
      summary: 'Venue with its seat map',
      access: 'public',
      data: ref('Venue'),
      errors: [ErrorCode.NOT_FOUND],
    },
    delete: {
      tag: 'Venues',
      summary: 'Delete an unused venue (owner or admin)',
      access: 'organizer',
      status: 204,
      errors: [ErrorCode.NOT_FOUND, ErrorCode.VENUE_IN_USE],
    },
  },
  '/events': {
    get: {
      tag: 'Events',
      summary: 'Published upcoming events: search, filters, sort and paging',
      access: 'public',
      query: listEventsQuerySchema,
      data: arrayOf(ref('Event')),
      paginated: true,
    },
    post: {
      tag: 'Events',
      summary: 'Create an event (draft or published)',
      access: 'organizer',
      body: createEventSchema,
      data: ref('Event'),
      status: 201,
      errors: [ErrorCode.NOT_FOUND, ErrorCode.EVENT_SCHEDULE_CONFLICT],
    },
  },
  '/events/mine': {
    get: {
      tag: 'Events',
      summary: "The organizer's own events in every status",
      access: 'organizer',
      query: listMyEventsQuerySchema,
      data: arrayOf(ref('Event')),
      paginated: true,
    },
  },
  '/events/{id}': {
    get: {
      tag: 'Events',
      summary: 'Event with its seat map (served from the LRU cache)',
      description: 'Drafts are visible only to their organizer and admins.',
      access: 'optional',
      data: ref('EventDetails'),
      errors: [ErrorCode.NOT_FOUND],
    },
    patch: {
      tag: 'Events',
      summary: 'Edit an event (owner or admin)',
      access: 'organizer',
      body: updateEventSchema,
      data: ref('Event'),
      errors: [
        ErrorCode.NOT_FOUND,
        ErrorCode.EVENT_NOT_EDITABLE,
        ErrorCode.EVENT_SCHEDULE_CONFLICT,
      ],
    },
    delete: {
      tag: 'Events',
      summary: 'Delete a draft',
      access: 'organizer',
      status: 204,
      errors: [ErrorCode.NOT_FOUND, ErrorCode.INVALID_STATUS_TRANSITION],
    },
  },
  '/events/{id}/publish': {
    post: {
      tag: 'Events',
      summary: 'Publish a draft',
      access: 'organizer',
      data: ref('Event'),
      errors: [ErrorCode.NOT_FOUND, ErrorCode.INVALID_STATUS_TRANSITION],
    },
  },
  '/events/{id}/cancel': {
    post: {
      tag: 'Events',
      summary: 'Cancel an event',
      access: 'organizer',
      data: ref('Event'),
      errors: [ErrorCode.NOT_FOUND, ErrorCode.INVALID_STATUS_TRANSITION],
    },
  },
  '/events/{id}/seats': {
    get: {
      tag: 'Bookings',
      summary: 'Live seat status (never cached)',
      access: 'optional',
      data: ref('SeatAvailability'),
      meta: { serverTime: dateTime },
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/events/{id}/pricing': {
    get: {
      tag: 'Pricing',
      summary: 'Live prices per seat type with the adjustments that apply (Strategy)',
      access: 'optional',
      data: ref('PriceQuote'),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/events/{id}/best-seats': {
    get: {
      tag: 'Pricing',
      summary: 'Best adjacent seats for a group (sliding window + scoring)',
      access: 'optional',
      query: bestSeatsQuerySchema,
      data: ref('BestSeats'),
      errors: [ErrorCode.NOT_FOUND, ErrorCode.EVENT_NOT_BOOKABLE, ErrorCode.HOLD_LIMIT_EXCEEDED],
    },
  },
  '/events/{id}/waitlist': {
    get: {
      tag: 'Waitlist',
      summary: 'The waiting queue in serving order (event organizer or admin)',
      access: 'organizer',
      data: arrayOf(ref('WaitlistEntry')),
      errors: [ErrorCode.NOT_FOUND],
    },
    post: {
      tag: 'Waitlist',
      summary: 'Join the waitlist',
      access: 'signed-in',
      body: joinWaitlistSchema,
      data: ref('WaitlistEntry'),
      status: 201,
      errors: [
        ErrorCode.NOT_FOUND,
        ErrorCode.EVENT_NOT_BOOKABLE,
        ErrorCode.WAITLIST_ALREADY_JOINED,
        ErrorCode.HOLD_LIMIT_EXCEEDED,
      ],
    },
  },
  '/events/{id}/waitlist/me': {
    get: {
      tag: 'Waitlist',
      summary: 'My place in the queue',
      access: 'signed-in',
      data: ref('WaitlistEntry'),
      errors: [ErrorCode.NOT_FOUND],
    },
    delete: {
      tag: 'Waitlist',
      summary: 'Leave the waitlist',
      access: 'signed-in',
      data: ref('WaitlistEntry'),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/events/{id}/waitlist/promote': {
    post: {
      tag: 'Waitlist',
      summary: 'Offer free seats to the front of the queue now',
      access: 'organizer',
      data: arrayOf(ref('WaitlistEntry')),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/events/{id}/check-in': {
    get: {
      tag: 'Check-in',
      summary: 'Door totals and the check-in window',
      access: 'organizer',
      data: ref('CheckInSummary'),
      errors: [ErrorCode.NOT_FOUND],
    },
    post: {
      tag: 'Check-in',
      summary: 'Admit a ticket by QR payload or short code',
      description: 'A ticket is admitted once, even when several scanners race.',
      access: 'organizer',
      body: checkInSchema,
      data: ref('CheckInResult'),
      errors: [
        ErrorCode.NOT_FOUND,
        ErrorCode.TICKET_INVALID,
        ErrorCode.TICKET_NOT_FOUND,
        ErrorCode.TICKET_WRONG_EVENT,
        ErrorCode.TICKET_ALREADY_CHECKED_IN,
        ErrorCode.TICKET_VOID,
        ErrorCode.CHECK_IN_CLOSED,
      ],
    },
  },
  '/bookings': {
    post: {
      tag: 'Bookings',
      summary: 'Hold seats, all or nothing, for HOLD_TTL_SECONDS',
      access: 'signed-in',
      body: holdSeatsSchema,
      data: ref('Booking'),
      status: 201,
      meta: { serverTime: dateTime },
      errors: [
        ErrorCode.NOT_FOUND,
        ErrorCode.EVENT_NOT_BOOKABLE,
        ErrorCode.SEATS_UNAVAILABLE,
        ErrorCode.HOLD_LIMIT_EXCEEDED,
        ErrorCode.HOLD_ALREADY_ACTIVE,
      ],
    },
  },
  '/bookings/mine': {
    get: {
      tag: 'Bookings',
      summary: "The caller's bookings, newest first",
      access: 'signed-in',
      query: listMyBookingsQuerySchema,
      data: arrayOf(ref('Booking')),
      paginated: true,
      meta: { serverTime: dateTime },
    },
  },
  '/bookings/{id}': {
    get: {
      tag: 'Bookings',
      summary: 'One booking with the actions allowed next',
      access: 'signed-in',
      data: ref('Booking'),
      meta: { serverTime: dateTime },
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/bookings/{id}/confirm': {
    post: {
      tag: 'Bookings',
      summary: 'Checkout: sell the held seats',
      access: 'signed-in',
      data: ref('Booking'),
      meta: { serverTime: dateTime },
      errors: [ErrorCode.NOT_FOUND, ErrorCode.BOOKING_EXPIRED, ErrorCode.INVALID_STATUS_TRANSITION],
    },
  },
  '/bookings/{id}/cancel': {
    post: {
      tag: 'Bookings',
      summary: 'Release a hold, or cancel a confirmed booking before the cut-off',
      access: 'signed-in',
      data: ref('Booking'),
      meta: { serverTime: dateTime },
      errors: [
        ErrorCode.NOT_FOUND,
        ErrorCode.BOOKING_NOT_CANCELLABLE,
        ErrorCode.INVALID_STATUS_TRANSITION,
      ],
    },
  },
  '/bookings/{id}/tickets': {
    get: {
      tag: 'Tickets',
      summary: 'The tickets of a confirmed booking',
      access: 'signed-in',
      data: arrayOf(ref('Ticket')),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/tickets/mine': {
    get: {
      tag: 'Tickets',
      summary: "The caller's tickets, soonest event first",
      access: 'signed-in',
      query: listMyTicketsQuerySchema,
      data: arrayOf(ref('Ticket')),
      paginated: true,
    },
  },
  '/tickets/{id}': {
    get: {
      tag: 'Tickets',
      summary: 'One ticket with its signed QR payload and PNG QR code',
      access: 'signed-in',
      data: ref('TicketWithQr'),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
  '/notifications': {
    get: {
      tag: 'Notifications',
      summary: "The caller's notifications, newest first",
      access: 'signed-in',
      query: listNotificationsQuerySchema,
      data: arrayOf(ref('Notification')),
      paginated: true,
      meta: { unread: int },
    },
  },
  '/notifications/read-all': {
    post: {
      tag: 'Notifications',
      summary: 'Mark every notification read',
      access: 'signed-in',
      data: object({ updated: int }),
    },
  },
  '/notifications/{id}/read': {
    post: {
      tag: 'Notifications',
      summary: 'Mark one notification read',
      access: 'signed-in',
      data: ref('Notification'),
      errors: [ErrorCode.NOT_FOUND],
    },
  },
};

export interface OpenApiOptions {
  /** Base path of the versioned API, e.g. `/api/v1`. */
  basePath: string;
  version: string;
}

/** Builds the document once at startup; it is plain JSON. */
export function buildOpenApiDocument({ basePath, version }: OpenApiOptions): JsonSchema {
  const paths = Object.fromEntries(
    Object.entries(operations).map(([path, methods]) => [
      path,
      Object.fromEntries(
        Object.entries(methods).map(([method, spec]) => [method, operation(path, spec)]),
      ),
    ]),
  );
  return {
    openapi: '3.1.0',
    info: {
      title: 'EventSeat API',
      version,
      description: [
        'Event ticketing with generated seat maps, race-free seat holds, dynamic pricing, waitlists, live seat updates and QR tickets.',
        '',
        'Every response uses an envelope: `{ success: true, data, meta? }` or `{ success: false, error: { code, message, details?, requestId? } }`. `error.code` is stable, so clients can translate it.',
        '',
        'Money is in minor units. Live seat changes and notifications are pushed over Socket.io at `' +
          basePath +
          '/realtime` (`event:watch` → `seats:changed`; `notification:new` with an access token in `auth.token`).',
      ].join('\n'),
      license: { name: 'MIT', identifier: 'MIT' },
    },
    servers: [{ url: basePath }],
    tags: [
      'Health',
      'Auth',
      'Users',
      'Venues',
      'Events',
      'Bookings',
      'Pricing',
      'Waitlist',
      'Tickets',
      'Check-in',
      'Notifications',
    ].map((name) => ({ name })),
    paths,
    components: {
      schemas,
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        refreshCookie: { type: 'apiKey', in: 'cookie', name: REFRESH_COOKIE },
      },
    },
  };
}

/** Lists `METHOD /path` for every documented operation, e.g. for route coverage tests. */
export function documentedOperations(): { method: Method; path: string }[] {
  return Object.entries(operations).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => ({ method: method as Method, path })),
  );
}
