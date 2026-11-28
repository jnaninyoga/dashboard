import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import * as schema from './schema';

if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not defined');
}

// Singleton pattern for Next.js hot reloading
const globalForDb = globalThis as unknown as {
	conn: ReturnType<typeof postgres> | undefined;
};

// The app reaches Supabase through its Transaction pooler (port 6543; see
// ./pooler.ts for why never the Session one), which can't keep prepared
// statements between queries. Idle connections close after 20 s: a suspended
// Vercel function keeps whatever it held open, so a short life keeps those
// few, and the next request after a long pause opens a fresh one instead of
// reusing a socket the network may have dropped.
const client =
	globalForDb.conn ??
	postgres(process.env.DATABASE_URL, { prepare: false, idle_timeout: 20 });

if (process.env.NODE_ENV !== "production") globalForDb.conn = client;

export const db = drizzle(client, { schema });