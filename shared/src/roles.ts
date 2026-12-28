/** Row-level security roles / helper constants shared with generated apps. */

/** For database roles used when running read-only SQL (cannot write). */
export const READONLY_ROLE = 'read_only';
export const AUTHENTICATED_ROLE = 'authenticated';
export const ANON_ROLE = 'anon';

/** Column we add to authenticated tables for ownership checks. */
export const OWNER_COLUMN = 'user_id' as const;