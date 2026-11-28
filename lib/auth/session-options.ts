import type { BetterAuthOptions } from "better-auth";

/**
 * Every request still checks who she is: pages, the proxy and every server
 * action (each one a public endpoint). What changes is the cost. After one
 * database lookup, Better Auth keeps a signed copy of the session in a
 * cookie for 5 minutes, and checks in that window verify the signature
 * instead of querying the database. Before, one tap cost a lookup in the
 * proxy, another in the page and one per prefetched link, each a round trip
 * to the database.
 *
 * The price: a session signed out or deleted elsewhere keeps working for up
 * to 5 minutes (owner's call, 2026-11-28). The allowlist is still checked on
 * every request, from the email in the signed cookie.
 */
export const SESSION_OPTIONS: BetterAuthOptions["session"] = {
	cookieCache: { enabled: true, maxAge: 5 * 60 },
};
