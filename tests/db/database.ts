import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { testDatabaseUrl } from "./url";

/** Creates the test database if it isn't there, and brings it to the latest migration. */
export default async function setup(): Promise<void> {
	const url = new URL(testDatabaseUrl());
	const name = url.pathname.slice(1);
	const server = postgres(new URL("/postgres", url).href, { max: 1 });
	const [found] = await server`select 1 from pg_database where datname = ${name}`;
	if (!found) await server`create database ${server(name)}`;
	await server.end();
	const client = postgres(url.href, { max: 1, onnotice: () => {} });
	await migrate(drizzle(client), { migrationsFolder: "services/database/migrations" });
	await client.end();
}
