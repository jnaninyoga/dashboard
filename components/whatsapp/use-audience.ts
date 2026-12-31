"use client";

import { useEffect, useRef, useState } from "react";

import { type ClientListChoice } from "@/lib/actions/whatsapp/lists";
import { type AudiencePreview, type ClientChoice } from "@/lib/actions/whatsapp/messages";
import { type NamedPreset } from "@/lib/domain/whatsapp/audience";
import { type OkHow } from "@/lib/domain/whatsapp/consent";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";
import { notify, notifyActionError } from "@/lib/feedback/notify";

import { type WhatsappApi } from "./api";

/** The group she starts from: one of ours, or a list she saved. */
export type GroupKey = NamedPreset | `list:${string}`;

const RECHECK_MS = 400;
const NOBODY: AudiencePreview = { recipients: [], leftOut: [], writtenToday: [] };

/**
 * Who gets the message: a group, the clients she adds to it, and the phones
 * she unticks. The server says who can get it, again whenever the clients or
 * the fields in the text change; ticks are only ours.
 */
export function useAudience(api: WhatsappApi, text: string) {
	const [group, setGroup] = useState<GroupKey | null>(null);
	const [groupClients, setGroupClients] = useState<ClientChoice[]>([]);
	const [loadingGroup, setLoadingGroup] = useState(false);
	const [added, setAdded] = useState<ClientChoice[]>([]);
	const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
	const [answer, setAnswer] = useState<{ key: string; data?: AudiencePreview } | null>(null);
	const [round, setRound] = useState(0);
	const asked = useRef(0);

	const people = [...new Map([...groupClients, ...added].map((client) => [client.id, client])).values()];
	const key = JSON.stringify([people.map((client) => client.id), fieldsUsed(text), round]);

	useEffect(() => {
		const [clientIds, fields] = JSON.parse(key) as [string[], string[]];
		if (!clientIds.length) return;
		let live = true;
		const timer = setTimeout(async () => {
			const result = await api
				.audience({ clientIds, text: fields.map((field) => `{{${field}}}`).join(" ") })
				.catch((): { data?: AudiencePreview; error: string } => ({ error: "Couldn't check who gets it" }));
			// The last answer stays on screen while she tries again.
			if (live) setAnswer((last) => ({ key, data: result.data ?? last?.data }));
			if (live && result.error) notifyActionError(result, "Couldn't check who gets it");
		}, RECHECK_MS);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [api, key]);

	const { recipients, leftOut, writtenToday } = (people.length ? answer?.data : null) ?? NOBODY;
	const sorted = [...recipients].sort((a, b) => a.names[0].localeCompare(b.names[0]));
	const chosen = sorted.filter((recipient) => !unticked.has(recipient.phoneKey));
	const untickedClients = new Set(recipients.filter((recipient) => unticked.has(recipient.phoneKey)).flatMap((recipient) => recipient.clientIds));

	const pickGroup = async (next: GroupKey) => {
		const turn = ++asked.current;
		setGroup(next);
		setLoadingGroup(true);
		const preset = next.startsWith("list:") ? { listId: next.slice(5) } : (next as NamedPreset);
		const result = await api.group(preset).catch((): { data?: ClientChoice[]; error: string } => ({ error: "Couldn't load these clients" }));
		// She picked another one meanwhile.
		if (turn !== asked.current) return;
		setLoadingGroup(false);
		if (!result.data) {
			notifyActionError(result, "Couldn't load these clients");
			return;
		}
		setGroupClients(result.data);
		setUnticked(new Set());
	};

	return {
		group,
		people,
		recipients: sorted,
		/** The phones that get it. */
		chosen,
		leftOut,
		unticked,
		/** Those of the chosen that count towards today's limit. */
		newPhones: chosen.filter((recipient) => !writtenToday.includes(recipient.phoneKey)).length,
		/** Everyone she picked, whether they can get it yet or not: what a saved list keeps. */
		listed: people.filter((client) => !untickedClients.has(client.id)).map((client) => client.id),
		loadingGroup,
		/** The answer on screen isn't about these clients and this text yet. */
		checking: loadingGroup || (people.length > 0 && answer?.key !== key),
		start: (clients: ClientChoice[]) => setAdded(clients),
		pickGroup,
		/** A list she just saved becomes the group; nothing on screen moves. */
		keepAs: (list: ClientListChoice) => {
			setGroup(`list:${list.id}`);
			setGroupClients(people.filter((client) => list.clientIds.includes(client.id)));
			setAdded([]);
			setUnticked(new Set());
		},
		forgetGroup: () => {
			setAdded(people);
			setGroupClients([]);
			setGroup(null);
		},
		add: (client: ClientChoice) => setAdded((now) => [...now.filter((one) => one.id !== client.id), client]),
		toggle: (phoneKey: string) =>
			setUnticked((now) => {
				const next = new Set(now);
				if (!next.delete(phoneKey)) next.add(phoneKey);
				return next;
			}),
		recheck: () => setRound((n) => n + 1),
		markAgreed: async (clientIds: string[], how: OkHow) => {
			const result = await api.markAgreed(clientIds, how).catch((): { data?: { phones: number }; error: string } => ({ error: "Couldn't save the agreements" }));
			if (!result.data) {
				notifyActionError(result, "Couldn't save the agreements");
				return;
			}
			notify.success(result.data.phones === 1 ? "Agreement saved" : `${result.data.phones} agreements saved`);
			setRound((n) => n + 1);
		},
	};
}
export type Audience = ReturnType<typeof useAudience>;
