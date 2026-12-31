// The clients as the message rules read them (lib/domain/whatsapp/audience.ts).

import { type Candidate } from "@/lib/domain/whatsapp/audience";
import { db } from "@/services/database";
import { attendanceLedger, clients, clientWallets, whatsappPhones } from "@/services/database/schema";

import { and, asc, eq, inArray, isNull, max, ne } from "drizzle-orm";

/** Every client, or those with these ids, with their cards and last visit. */
export async function loadCandidates(ids?: string[]): Promise<Candidate[]> {
	if (ids && !ids.length) return [];
	const [rows, visits] = await Promise.all([
		db.query.clients.findMany({
			where: ids ? inArray(clients.id, ids) : undefined,
			columns: { id: true, fullName: true, phone: true, birthDate: true },
			with: { wallets: { where: ne(clientWallets.status, "cancelled"), with: { product: { columns: { name: true } } } } },
			orderBy: asc(clients.fullName),
		}),
		db
			.select({ clientId: clientWallets.clientId, last: max(attendanceLedger.checkInTime) })
			.from(attendanceLedger)
			.innerJoin(clientWallets, eq(attendanceLedger.walletId, clientWallets.id))
			// Check-ins of cancelled sessions aren't visits.
			.where(and(isNull(attendanceLedger.cancelledAt), ids ? inArray(clientWallets.clientId, ids) : undefined))
			.groupBy(clientWallets.clientId),
	]);
	const lastVisit = new Map(visits.map((visit) => [visit.clientId, visit.last]));
	return rows.map((client) => ({ ...client, lastCheckIn: lastVisit.get(client.id) ?? null }));
}

/** Where these phones stand; a phone nobody asked has no entry. */
export async function loadConsent(keys: string[]): Promise<Map<string, { okAt: Date | null; stopAt: Date | null }>> {
	if (!keys.length) return new Map();
	const rows = await db.select().from(whatsappPhones).where(inArray(whatsappPhones.phoneKey, keys));
	return new Map(rows.map((row) => [row.phoneKey, row]));
}
