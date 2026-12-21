"use server";

import { requireUser } from "@/lib/auth/require-user";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { type ClientListInput, clientListSchema } from "@/lib/validators/whatsapp";
import { db } from "@/services/database";
import { clientLists, clients } from "@/services/database/schema";

import { asc, eq } from "drizzle-orm";

export type ClientListChoice = { id: string; name: string; clientIds: string[] };

/** Her saved lists of clients. One who was deleted since is simply no longer on them. */
export async function getClientListsAction(): Promise<{ data?: ClientListChoice[]; error?: string; ref?: string }> {
	await requireUser();
	try {
		const [lists, everyone] = await Promise.all([
			db.select().from(clientLists).orderBy(asc(clientLists.name)),
			db.select({ id: clients.id }).from(clients),
		]);
		const known = new Set(everyone.map((client) => client.id));
		return { data: lists.map(({ id, name, clientIds }) => ({ id, name, clientIds: clientIds.filter((one) => known.has(one)) })) };
	} catch (error) {
		return { error: "Couldn't load your lists", ref: logServerError("Loading client lists", withoutVisitorData(error)) };
	}
}

/** Saves a new list, or changes one. */
export async function saveClientListAction(input: ClientListInput): Promise<{ data?: ClientListChoice; error?: string; ref?: string }> {
	await requireUser();
	const parsed = clientListSchema.safeParse(input);
	if (!parsed.success) return { error: parsed.error.issues[0].message };
	const { id, name, clientIds } = parsed.data;
	try {
		const [saved] = id
			? await db.update(clientLists).set({ name, clientIds, updatedAt: new Date() }).where(eq(clientLists.id, id)).returning()
			: await db.insert(clientLists).values({ name, clientIds }).returning();
		if (!saved) return { error: "This list isn't there any more" };
		return { data: { id: saved.id, name: saved.name, clientIds: saved.clientIds } };
	} catch (error) {
		return { error: "Couldn't save the list", ref: logServerError("Saving a client list", withoutVisitorData(error)) };
	}
}

export async function deleteClientListAction(id: string): Promise<{ success?: true; error?: string; ref?: string }> {
	await requireUser();
	try {
		await db.delete(clientLists).where(eq(clientLists.id, id));
		return { success: true };
	} catch (error) {
		return { error: "Couldn't delete the list", ref: logServerError("Deleting a client list", withoutVisitorData(error)) };
	}
}
