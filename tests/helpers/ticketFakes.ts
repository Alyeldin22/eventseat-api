import type {
  TicketCounts,
  TicketListFilter,
  TicketRepository,
} from '../../src/modules/tickets/ticket.repository.js';
import type { TicketQrRenderer } from '../../src/modules/tickets/TicketQrRenderer.js';
import {
  type NewTicket,
  type Ticket,
  TicketStatus,
} from '../../src/modules/tickets/ticket.types.js';
import { type Page, type PageRequest, pageOffset } from '../../src/shared/http/pagination.js';

const duplicateKey = (index: string) =>
  Object.assign(new Error(`E11000 duplicate key error index: ${index}`), { code: 11_000 });

/** Same contract as MongoTicketRepository, including both unique indexes. */
export class InMemoryTicketRepository implements TicketRepository {
  readonly tickets = new Map<string, Ticket>();
  private sequence = 0;

  createMany(batch: NewTicket[]): Promise<Ticket[]> {
    const created: Ticket[] = [];
    for (const data of batch) {
      const all = [...this.tickets.values()];
      if (all.some((t) => t.bookingId === data.bookingId && t.seat.seatId === data.seat.seatId)) {
        return Promise.reject(duplicateKey('bookingId_1_seat.seatId_1'));
      }
      if (all.some((t) => t.event.id === data.event.id && t.shortCode === data.shortCode)) {
        return Promise.reject(duplicateKey('event.id_1_shortCode_1'));
      }
      this.sequence += 1;
      const ticket: Ticket = {
        ...structuredClone(data),
        id: 't' + this.sequence.toString(16).padStart(23, '0'),
        status: TicketStatus.VALID,
        checkedInAt: null,
        checkedInBy: null,
        voidedAt: null,
        createdAt: data.issuedAt,
        updatedAt: data.issuedAt,
      };
      this.tickets.set(ticket.id, ticket);
      created.push(structuredClone(ticket));
    }
    return Promise.resolve(created);
  }

  findById(id: string): Promise<Ticket | null> {
    const ticket = this.tickets.get(id);
    return Promise.resolve(ticket ? structuredClone(ticket) : null);
  }

  findByShortCode(eventId: string, shortCode: string): Promise<Ticket | null> {
    const found = [...this.tickets.values()].find(
      (t) => t.event.id === eventId && t.shortCode === shortCode,
    );
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  findByBooking(bookingId: string): Promise<Ticket[]> {
    return Promise.resolve(
      [...this.tickets.values()]
        .filter((t) => t.bookingId === bookingId)
        .sort((a, b) => a.seat.seatId.localeCompare(b.seat.seatId))
        .map((t) => structuredClone(t)),
    );
  }

  listByUser(
    userId: string,
    page: PageRequest,
    filter: TicketListFilter = {},
  ): Promise<Page<Ticket>> {
    const items = [...this.tickets.values()]
      .filter(
        (t) =>
          t.userId === userId &&
          (!filter.statuses || filter.statuses.includes(t.status)) &&
          (!filter.eventId || t.event.id === filter.eventId),
      )
      .sort(
        (a, b) =>
          a.event.startsAt.getTime() - b.event.startsAt.getTime() ||
          a.bookingId.localeCompare(b.bookingId) ||
          a.seat.seatId.localeCompare(b.seat.seatId),
      );
    const start = pageOffset(page);
    return Promise.resolve({
      items: items.slice(start, start + page.limit).map((t) => structuredClone(t)),
      total: items.length,
      ...page,
    });
  }

  checkIn(id: string, by: string, at: Date): Promise<Ticket | null> {
    const ticket = this.tickets.get(id);
    if (!ticket || ticket.status !== TicketStatus.VALID) return Promise.resolve(null);
    const updated: Ticket = {
      ...ticket,
      status: TicketStatus.CHECKED_IN,
      checkedInAt: at,
      checkedInBy: by,
      updatedAt: at,
    };
    this.tickets.set(id, updated);
    return Promise.resolve(structuredClone(updated));
  }

  voidByBooking(bookingId: string, at: Date): Promise<number> {
    let changed = 0;
    for (const ticket of this.tickets.values()) {
      if (ticket.bookingId === bookingId && ticket.status === TicketStatus.VALID) {
        this.tickets.set(ticket.id, { ...ticket, status: TicketStatus.VOID, voidedAt: at });
        changed += 1;
      }
    }
    return Promise.resolve(changed);
  }

  countByStatus(eventId: string): Promise<TicketCounts> {
    const counts: TicketCounts = { VALID: 0, CHECKED_IN: 0, VOID: 0 };
    for (const ticket of this.tickets.values()) {
      if (ticket.event.id === eventId) counts[ticket.status] += 1;
    }
    return Promise.resolve(counts);
  }
}

/** Deterministic QR "image" so tests can assert on it. */
export const fakeQr: TicketQrRenderer = {
  toDataUrl: (payload) =>
    Promise.resolve(`data:image/png;base64,${Buffer.from(payload).toString('base64')}`),
};

export const TICKET_SECRET = 'test-ticket-secret-that-is-at-least-32-chars';

/** Short codes from a fixed list, for collision tests. */
export function scriptedShortCodes(codes: string[]): () => string {
  let i = 0;
  return () => codes[i++ % codes.length]!;
}
