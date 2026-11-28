/**
 * Supabase's pooler has two doors on the same host. Session mode (5432) gives
 * every client its own Postgres connection for as long as the client stays
 * connected, and allows 15 at once. Vercel functions keep their connections
 * open while suspended, so a few page loads used them all, and from then on
 * every request that needed a new connection was refused: the session check
 * failed first, and she saw "Something drifted away" with code 3914836991.
 * Transaction mode (6543) only lends a connection for the length of a query
 * or transaction, so idle clients hold none and a busy moment waits instead
 * of failing. It's the mode Supabase recommends for serverless functions.
 *
 * Returns why the URL can't be used by the app, or null when it's fine.
 * A plain module (no database client), so `next.config.ts` can import it.
 */
export function sessionPoolerProblem(databaseUrl: string | undefined): string | null {
	if (!databaseUrl) return null;
	let url: URL;
	try {
		url = new URL(databaseUrl);
	} catch {
		return null;
	}
	if (!url.hostname.endsWith(".pooler.supabase.com")) return null;
	if ((url.port || "5432") !== "5432") return null;
	return `DATABASE_URL uses Supabase's Session pooler (${url.hostname}:5432), which refuses connections past 15 and breaks the dashboard. Use the Transaction pooler on port 6543 for the app; keep 5432 for pg_dump and migrations.`;
}
