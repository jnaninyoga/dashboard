import { getClientWhatsappAction, setPhoneConsentAction } from "@/lib/actions/whatsapp/consent";
import { getPresetClientsAction, searchClientsAction } from "@/lib/actions/whatsapp/messages";
import { db } from "@/services/database";
import { clients } from "@/services/database/schema";

import { sql } from "drizzle-orm";
import { afterEach, it, vi } from "vitest";

import { check, reset } from "./kit";

afterEach(() => vi.restoreAllMocks());

it("a failure never puts a client's phone in the logs", async () => {
	await reset();
	const [client] = await db
		.insert(clients)
		.values({ fullName: "Amina Test", phone: "+212600000001", birthDate: "1990-01-01", gender: "female" })
		.returning();
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});
	const lines = () => logged.mock.calls.flat().map((one) => (one instanceof Error ? `${one.message} ${JSON.stringify(one)} ${String(one.cause)}` : JSON.stringify(one))).join("\n");

	await db.execute(sql`alter table whatsapp_phones rename to whatsapp_phones_away`);
	const failures = [
		await getPresetClientsAction("agreed"),
		await getClientWhatsappAction(client.id),
		await setPhoneConsentAction(client.id, { agreed: true, how: "form" }),
	];
	await db.execute(sql`alter table whatsapp_phones_away rename to whatsapp_phones`);
	await db.execute(sql`alter table clients rename to clients_away`);
	failures.push(await searchClientsAction("06 00 00 00 01"));
	await db.execute(sql`alter table clients_away rename to clients`);

	check("each failed, with a code for the developer", failures.every((result) => !!result.error && !!result.ref), failures);
	check("the log says what failed", lines().includes("whatsapp_phones"));
	check("and no phone is in it", !/6 ?0{2} ?0{2} ?0{2} ?0?1/.test(lines()) && !lines().includes("600000001"), lines().slice(0, 400));
});
