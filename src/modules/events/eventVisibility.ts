import { AppError } from '../../shared/errors/index.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import { type Event, EventStatus } from './event.types.js';

/**
 * Drafts exist only for their organizer and admins; everyone else gets the
 * same 404 as for a missing event, so draft ids cannot be probed.
 */
export function assertEventVisible(
  event: Pick<Event, 'id' | 'status' | 'organizerId'>,
  viewer?: AuthPrincipal,
): void {
  if (event.status === EventStatus.DRAFT && !(viewer && canManage(viewer, event.organizerId))) {
    throw AppError.notFound('Event', event.id);
  }
}
