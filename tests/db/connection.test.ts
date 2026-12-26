import { deleteConnection,loadConnection, markConnectionLapsed, saveConnection } from "@/lib/whatsapp/connection";
import { db } from "@/services/database";
import { whatsappConnection } from "@/services/database/schema";

import { it } from "vitest";

import { check, reset } from "./kit";

it("one connection, sealed", async () => {
	await reset();
	check("nothing connected", (await loadConnection()) === null);
	const input = { mode: "second_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "+1 555", displayName: "Test", token: "EAAG-secret", replyPhone: "+212600000009" };
	await saveConnection(input, "test-user");
	const loaded = await loadConnection();
	check("the token round-trips", loaded?.token === "EAAG-secret" && loaded.brokenAt === null, loaded);
	const [row] = await db.select().from(whatsappConnection);
	check("the row holds no plain token", !JSON.stringify(row).includes("EAAG"));
	await markConnectionLapsed();
	const first = (await loadConnection())?.brokenAt;
	await markConnectionLapsed();
	check("lapsed, and keeps the first moment", !!first && (await loadConnection())?.brokenAt?.getTime() === first.getTime());
	await saveConnection({ ...input, displayName: "Again" }, null);
	const again = await loadConnection();
	check("reconnecting clears it, still one row", again?.brokenAt === null && again.displayName === "Again" && (await db.select().from(whatsappConnection)).length === 1, again);
	process.env.META_TOKEN_KEY = Buffer.alloc(32, 9).toString("base64");
	const other = await loadConnection().then(() => "opened", (e: Error) => e.message);
	check("another key says so", other !== "opened" && other.includes("META_TOKEN_KEY"), other);
	process.env.META_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
	await deleteConnection();
	check("disconnected", (await loadConnection()) === null);
});
