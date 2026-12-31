import { db } from "@/services/database";
import { users } from "@/services/database/schema";

import { sql } from "drizzle-orm";
import { expect } from "vitest";

/** One fact about the state just reached. The test goes on after a failure, so one run shows them all. */
export function check(name: string, ok: boolean, got?: unknown): void {
	expect.soft(ok, `${name}${ok ? "" : ` (got ${JSON.stringify(got)})`}`).toBe(true);
}

export async function reset(): Promise<void> {
	await db.execute(
		sql`truncate whatsapp_messages, whatsapp_sends, whatsapp_templates, whatsapp_files, whatsapp_file_parts, whatsapp_connection, whatsapp_phones, client_lists, push_subscriptions, attendance_ledger, client_wallets, clients cascade`,
	);
	await db.insert(users).values({ id: "test-user", name: "Test", email: "test@example.com" }).onConflictDoNothing();
}
