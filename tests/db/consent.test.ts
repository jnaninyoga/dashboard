import { createClientAction, updateClientAction } from "@/lib/actions/clients/mutations";
import { getClientWhatsappAction, setPhoneConsentAction } from "@/lib/actions/whatsapp/consent";
import { db } from "@/services/database";
import { clients, whatsappPhones } from "@/services/database/schema";

import { it } from "vitest";

import { check, reset } from "./kit";

const rows = () => db.select().from(whatsappPhones);
const form = (more: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries({ fullName: "Test Mother", phone: "+212661000001", birthDate: "1990-01-01", gender: "female", ...more })) f.append(k, v);
	return f;
};
const state = async (id: string) => (await getClientWhatsappAction(id)).data!;

it("a phone agrees, for everyone who shares it", async () => {
	await reset();
	const add = async (fullName: string, phone: string) =>
		(await db.insert(clients).values({ fullName, phone, birthDate: "1990-01-01", gender: "female" }).returning())[0].id;
	const mother = await add("Test Mother", "0661000001");
	const child = await add("Test Child", "+212 6 61 00 00 01");
	const other = await add("Someone Else", "+212661000002");
	const none = await add("No Phone", "123");

	check("nobody asked: no row needed", (await state(mother)).state === "not_asked" && (await rows()).length === 0);
	check("who shares the phone, however it's written", (await state(mother)).sharedWith.map((c) => c.fullName).join() === "Test Child", await state(mother));
	check("a phone of her own", (await state(other)).sharedWith.length === 0);

	await setPhoneConsentAction(child, { agreed: true, how: "in_person" });
	const agreed = await state(mother);
	check("recorded on one, agreed for both, one row", agreed.state === "agreed" && agreed.okHow === "in_person" && (await rows()).length === 1, agreed);
	await setPhoneConsentAction(mother, { agreed: false, stopped: true });
	check("stopped for both", (await state(child)).state === "stopped" && (await rows()).length === 1);
	await setPhoneConsentAction(child, { agreed: true, how: "whatsapp" });
	check("a newer agreement wins", (await state(mother)).state === "agreed");
	await setPhoneConsentAction(other, { agreed: true, how: "form" });
	await setPhoneConsentAction(other, { agreed: false, stopped: false });
	check("an agreement recorded by mistake is taken back", (await state(other)).state === "not_asked" && (await state(other)).okHow === null);
	check("the others are untouched", (await state(mother)).state === "agreed");

	check("a phone too short can't be used", !(await state(none)).phoneUsable && !!(await setPhoneConsentAction(none, { agreed: true, how: "form" })).error);
	check("an unknown way of agreeing is refused", !!(await setPhoneConsentAction(other, { agreed: true, how: "guess" as never })).error && (await state(other)).state === "not_asked");
	check("an unknown client is refused", !!(await setPhoneConsentAction("00000000-0000-0000-0000-000000000000", { agreed: true, how: "form" })).error);

	// The client form
	const before = (await rows()).find((r) => r.phoneKey === "212661000001");
	const r1 = await updateClientAction(mother, null, form({}));
	const after = (await rows()).find((r) => r.phoneKey === "212661000001");
	check("saving a client without touching the switch changes nothing", "success" in r1 && before!.okAt!.getTime() === after!.okAt!.getTime(), r1);
	await updateClientAction(mother, null, form({ whatsappOk: "no" }));
	check("switched off", (await rows()).find((r) => r.phoneKey === "212661000001")!.okAt === null);
	await updateClientAction(other, null, form({ fullName: "Someone Else", phone: "+212661000003", whatsappOk: "yes", whatsappOkHow: "form" }));
	check("switched on, with a new phone: the new phone agreed", (await state(other)).state === "agreed" && (await state(other)).okHow === "form");
	const created = await createClientAction(null, form({ fullName: "New Client", phone: "+212661000004", whatsappOk: "yes", whatsappOkHow: "in_person" }));
	check("a new client agrees on the form", "id" in created && (await state(created.id!)).state === "agreed", created);
	const quiet = await createClientAction(null, form({ fullName: "New Child", phone: "+212661000004" }));
	check("a new child on her phone doesn't take it back", "id" in quiet && (await state(quiet.id!)).state === "agreed", quiet);

	// A Stop is undone on the profile only, where she sees it.
	await setPhoneConsentAction(other, { agreed: false, stopped: true });
	const stopped = "+212661000003";
	const again = await updateClientAction(other, null, form({ fullName: "Someone Else", phone: stopped, whatsappOk: "yes", whatsappOkHow: "form" }));
	check("switched on for a phone that asked to stop: saved, still stopped, and she's told", (await state(other)).state === "stopped" && "stillStopped" in again && again.stillStopped === true, again);
	const moved = await updateClientAction(none, null, form({ fullName: "No Phone", phone: stopped, whatsappOk: "yes", whatsappOkHow: "in_person" }));
	check("nor by giving that phone to someone else", (await state(none)).state === "stopped" && "stillStopped" in moved && moved.stillStopped === true, moved);
	const sibling = await createClientAction(null, form({ fullName: "Another Child", phone: stopped, whatsappOk: "yes", whatsappOkHow: "in_person" }));
	check("nor by adding a child on it", "id" in sibling && (await state(sibling.id!)).state === "stopped" && "stillStopped" in sibling && sibling.stillStopped === true, sibling);
	const plain = await updateClientAction(none, null, form({ fullName: "No Phone", phone: "+212661000005", whatsappOk: "yes", whatsappOkHow: "form" }));
	check("an ordinary yes says nothing about a Stop", (await state(none)).state === "agreed" && !("stillStopped" in plain && plain.stillStopped), plain);
	await setPhoneConsentAction(other, { agreed: true, how: "in_person" });
	check("the profile can", (await state(other)).state === "agreed");
});
