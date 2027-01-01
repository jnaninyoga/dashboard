import { getOverdueInvoices } from "@/lib/actions/b2b/documents";
import { getRequest, getRequests } from "@/lib/actions/requests/queries";
import { healthAlertsFor } from "@/lib/requests/health";
import { addDays, studioDateString } from "@/lib/utils/time";
import { markConnectionLapsed, saveConnection, whatsappNeedsReconnecting } from "@/lib/whatsapp/connection";
import { db } from "@/services/database";
import { b2bDocuments, b2bPartners, b2bPayments, bookingRequests, clients, healthLogs } from "@/services/database/schema";

import { eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";

it("health alerts reach the booking", async () => {
	await reset();
	const add = async (fullName: string, phone: string) => (await db.insert(clients).values({ fullName, phone, birthDate: "1990-01-01", gender: "female" }).returning())[0].id;
	const note = (clientId: string, condition: string, over: Partial<typeof healthLogs.$inferInsert> = {}) =>
		db.insert(healthLogs).values({ clientId, category: "physical", condition, severity: "critical", isAlert: true, ...over });
	const book = async (name: string, phone: string, over: Partial<typeof bookingRequests.$inferInsert> = {}) =>
		(await db.insert(bookingRequests).values({ kind: "card", choiceLabel: "Card", name, phone, ...over }).returning())[0];

	const mother = await add("Test Mother", "+212600000001");
	const child = await add("Test Child", "0600000001");
	const healed = await add("Test Healed", "+212600000002");
	const moved = await add("Test Moved", "+212600000003");
	await note(child, "Asthma");
	await note(mother, "Likes mornings", { severity: "info", isAlert: false });
	await note(healed, "Sprained ankle", { endDate: "2026-01-01" });
	await note(moved, "Knee surgery");

	const shared = await book("Mother", "06 00 00 00 01");
	const over = await book("Healed", "0600000002");
	const newPhone = await book("Moved", "0699999999", { clientId: moved });
	const stranger = await book("Stranger", "0688888888");
	const odd = await book("Odd", "12");
	const erased = await book("", "", { clientId: moved, erasedAt: new Date() });
	const found = await healthAlertsFor([shared, over, newPhone, stranger, odd, erased]);

	check("a mother's booking shows her child's alert, by name", found[shared.id]?.map((c) => `${c.fullName}: ${c.alerts.map((a) => a.condition)}`).join() === "Test Child: Asthma", found[shared.id]);
	check("the client it was matched to counts when the phone changed", found[newPhone.id]?.[0].alerts[0].condition === "Knee surgery", found[newPhone.id]);
	check("nothing for a resolved note, a stranger, an odd phone or an erased booking", [over, stranger, odd, erased].every((r) => !(r.id in found)), found);

	const page = await getRequest(shared.id);
	check("the booking's page has them", page.data?.healthAlerts.length === 1 && page.data.healthAlerts[0].clientId === child, page);
	const list = await getRequests({ status: "new" });
	check("the lists don't carry anyone's health", list.data?.length === 6 && !JSON.stringify(list).includes("Asthma"), list.data?.length);
	check("no bookings, no query to fail", Object.keys(await healthAlertsFor([])).length === 0);
});

it("overdue invoices, with what's left", async () => {
	await reset();
	await db.delete(b2bPartners);
	const today = studioDateString();
	const [partner] = await db.insert(b2bPartners).values({ companyName: "Test Riad" }).returning();
	const invoice = async (documentNumber: string, dueDate: string, status: "unpaid" | "partially_paid" | "paid") =>
		(await db.insert(b2bDocuments).values({ type: "invoice", documentNumber, partnerId: partner.id, status, issueDate: addDays(dueDate, -15), dueDate, subtotal: "1000.00", totalAmount: "1000.00" }).returning())[0];
	const late = await invoice("T-1", addDays(today, -7), "partially_paid");
	await invoice("T-2", today, "unpaid");
	await invoice("T-3", addDays(today, -20), "paid");
	await db.insert(b2bPayments).values({ documentId: late.id, amount: "250.00", method: "cash" });

	const { data } = await getOverdueInvoices();
	check("only the late one, less what was paid", data?.length === 1 && data[0].left === 750 && data[0].daysLate === 7 && data[0].partner === "Test Riad", data);
	await db.update(b2bDocuments).set({ archivedAt: new Date() }).where(eq(b2bDocuments.id, late.id));
	check("archived, it's gone", (await getOverdueInvoices()).data?.length === 0);
	await db.delete(b2bPartners);
});

it("knows when WhatsApp needs reconnecting", async () => {
	await reset();
	check("not connected isn't broken", (await whatsappNeedsReconnecting()) === false);
	const connection = { mode: "own_number", wabaId: "w", phoneNumberId: "p", displayPhone: "+212 6", displayName: "Studio", token: "t", replyPhone: null } as const;
	await saveConnection(connection, null);
	check("connected", (await whatsappNeedsReconnecting()) === false);
	await markConnectionLapsed();
	check("Meta refused it", (await whatsappNeedsReconnecting()) === true);
	await saveConnection(connection, null);
	check("reconnected", (await whatsappNeedsReconnecting()) === false);
});
