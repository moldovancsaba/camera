/**
 * The filter of `GET /api/events`: query parameters narrow the list, they never widen the session's partner scope (INV-A11, P0-26).
 * A partner-scoped session sees only events of its accessible partners; a `partnerId` outside that set gives an empty list (the same answer
 * as the admin page, so the route does not confirm that the partner exists). The name search matches literally.
 */

import { escapeRegex } from '@/lib/security/regex';

export interface EventListFilterInput {
  isGlobalAdmin: boolean;
  accessiblePartnerIds: readonly string[];
  /** From the query string. */
  partnerId: string | null;
  /** From the query string. */
  search: string | null;
  /** 'true' | 'false' | null */
  active: string | null;
}

export function buildEventListFilter(input: EventListFilterInput): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (input.isGlobalAdmin) {
    if (input.partnerId) filter.partnerId = input.partnerId;
  } else {
    const allowed = new Set(input.accessiblePartnerIds);
    filter.partnerId = input.partnerId
      ? (allowed.has(input.partnerId) ? input.partnerId : { $in: [] })
      : { $in: [...allowed] };
  }
  if (input.search) filter.name = { $regex: escapeRegex(input.search), $options: 'i' };
  if (input.active !== null) filter.isActive = input.active === 'true';
  return filter;
}
