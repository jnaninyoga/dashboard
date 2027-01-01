// The health alerts behind a booking: she should see them before she answers,
// not only at the door. A plain server module, never "use server": its
// functions must not become endpoints anyone can call.

import { phoneKey } from "@/lib/domain/requests/phone";
import { db } from "@/services/database";
import { type BookingRequest, clients, type HealthLog, healthLogs } from "@/services/database/schema";

import { and, eq, isNull } from "drizzle-orm";

export type ClientAlerts = { clientId: string; fullName: string; alerts: HealthLog[] };

/**
 * For each booking (by id), the clients it may be for who have open health
 * alerts: the client it was matched to, and everyone with the same phone,
 * since a mother books for her children. Bookings without any are left out.
 */
export async function healthAlertsFor(
	requests: Pick<BookingRequest, "id" | "clientId" | "phone" | "erasedAt">[],
): Promise<Record<string, ClientAlerts[]>> {
	const open = requests.filter((request) => !request.erasedAt);
	if (!open.length) return {};

	// Few clients have alerts, so the phones are compared here rather than in SQL.
	const rows = await db
		.select({ log: healthLogs, fullName: clients.fullName, phone: clients.phone })
		.from(healthLogs)
		.innerJoin(clients, eq(healthLogs.clientId, clients.id))
		.where(and(eq(healthLogs.isAlert, true), isNull(healthLogs.endDate)))
		.orderBy(clients.fullName);
	const people = new Map<string, ClientAlerts & { phone: string | null }>();
	for (const { log, fullName, phone } of rows) {
		const person = people.get(log.clientId) ?? { clientId: log.clientId, fullName, phone: phoneKey(phone), alerts: [] };
		person.alerts.push(log);
		people.set(log.clientId, person);
	}

	return Object.fromEntries(
		open.flatMap((request) => {
			const key = phoneKey(request.phone);
			const found = [...people.values()].filter((person) => person.clientId === request.clientId || (!!key && person.phone === key));
			return found.length ? [[request.id, found.map(({ clientId, fullName, alerts }) => ({ clientId, fullName, alerts }))]] : [];
		}),
	);
}
