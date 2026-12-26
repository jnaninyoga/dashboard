"use client";

import { useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { type WhatsappApi } from "@/components/whatsapp/api";
import { NewMessageSheet } from "@/components/whatsapp/new-message-sheet";
import { SendPage } from "@/components/whatsapp/send-detail";
import { SendsList } from "@/components/whatsapp/sends-list";
import { type Composer, type SendDetail, type SendSummary, type SentFile } from "@/lib/actions/whatsapp/messages";
import { type LeftOut, type Recipient } from "@/lib/domain/whatsapp/audience";
import { HELD } from "@/lib/domain/whatsapp/state";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";

import { Message } from "iconsax-reactjs";

// Made-up clients: a mother and daughter on one phone, one in France, some
// who never said yes, one who stopped, one without a card.
type Person = { id: string; fullName: string; phone: string; shares?: string; answer?: "no" | "stopped"; card?: false };
const people: Person[] = [
	{ id: "1", fullName: "Amina Benali", phone: "+212600000001" },
	{ id: "2", fullName: "Yasmine Benali", phone: "+212600000001", shares: "1" },
	{ id: "3", fullName: "Camille Laurent", phone: "+33600000003" },
	{ id: "4", fullName: "Hind Tazi", phone: "+212600000004", answer: "no" },
	{ id: "5", fullName: "Imane Cherkaoui", phone: "+212600000005", answer: "no" },
	{ id: "6", fullName: "Khadija El Fassi", phone: "+212600000006", answer: "no" },
	{ id: "7", fullName: "Leïla Amrani", phone: "+212600000007", answer: "stopped" },
	{ id: "8", fullName: "Meryem Idrissi", phone: "+212600000008", card: false },
	...["Nadia Berrada", "Nora Saidi", "Rim Alaoui", "Salma Bennani", "Sanaa Kettani", "Sofia Lahlou", "Zineb Chraibi"].map((fullName, i) => ({
		id: String(20 + i),
		fullName,
		phone: `+2126000000${20 + i}`,
	})),
];

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const blank: Composer = {
	connection: { mode: "own_number", lapsed: false },
	limitPerDay: 250,
	usedToday: 12,
	lists: [{ id: "l1", name: "Mercredi matin", clientIds: ["1", "3", "20"] }],
	start: { text: "", language: "fr", clients: [], file: null },
};
const pdf: SentFile = { id: "00000000-0000-4000-8000-0000000000f1", kind: "document", name: "Planning de janvier.pdf", size: 486_000, hasThumb: false };

function fakeApi(composer: Composer | null, refuses = false): WhatsappApi {
	const agreed = new Set<string>();
	const of = (ids: string[]) => people.filter((person) => ids.includes(person.id));
	return {
		composer: async () => {
			await wait(300);
			return composer ? { data: composer } : { error: "Couldn't open New message" };
		},
		group: async (preset) => {
			await wait(300);
			if (typeof preset === "object") return { data: of(["1", "3", "20"]) };
			return { data: preset === "children" ? [] : preset === "card_ends_soon" ? of(["4", "5", "6"]) : people };
		},
		search: async (query) => ({ data: people.filter((person) => person.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 10) }),
		audience: async ({ clientIds, text }) => {
			await wait(200);
			const used = fieldsUsed(text);
			const recipients: Recipient[] = [];
			const leftOut: LeftOut[] = [];
			for (const person of of(clientIds).filter((one) => !one.shares || !clientIds.includes(one.shares))) {
				const sharing = [person, ...of(clientIds).filter((one) => one.shares === person.id)];
				const phone = { phoneKey: person.phone.slice(1), clientIds: sharing.map((one) => one.id), names: sharing.map((one) => one.fullName) };
				if (person.answer && !agreed.has(person.id)) leftOut.push({ ...phone, reason: person.answer === "no" ? "not_agreed" : "stopped" });
				else if (person.card === false && used.some((field) => field !== "first_name" && field !== "last_visit")) leftOut.push({ ...phone, reason: "missing_field", missing: "card" });
				else {
					const fields = { first_name: person.fullName.split(" ")[0], card: "Carte 10", sessions_left: "3", card_ends: "15 janvier", last_visit: "3 décembre" };
					recipients.push({ ...phone, phone: person.phone, clientId: person.id, fields });
				}
			}
			return { data: { recipients, leftOut, writtenToday: [] } };
		},
		markAgreed: async (ids) => {
			await wait(300);
			for (const id of ids) agreed.add(id);
			return { data: { phones: ids.length } };
		},
		saveList: async ({ id, name, clientIds }) => ({ data: { id: id ?? "l2", name, clientIds } }),
		deleteList: async () => ({ success: true }),
		upload: async (_, { name }, { signal, onProgress } = {}) => {
			for (const done of [0.25, 0.5, 0.75, 1]) {
				await wait(350);
				signal?.throwIfAborted();
				onProgress?.(done);
			}
			await wait(500);
			signal?.throwIfAborted();
			return refuses || name.includes("perdu") ? { error: "The connection dropped. Check it, then try again." } : {};
		},
		send: async ({ id }) => {
			await wait(600);
			return refuses ? { error: "Some clients changed since the preview. Check the list again." } : { data: { sendId: id, status: "waiting_approval" } };
		},
	};
}

const text = "Bonjour {{first_name}}, il vous reste {{sessions_left}} séances sur {{card}}, valable jusqu'au {{card_ends}}.\n\n*Le studio ferme du 24 au 26 décembre.* À très vite !";
const sheets = {
	blank: fakeApi(blank),
	filled: fakeApi({ ...blank, connection: { mode: "second_number", lapsed: false }, start: { text, language: "fr", clients: people, file: null } }),
	attached: fakeApi({ ...blank, start: { text: "Bonjour {{first_name}}, voici le planning de janvier. À très vite !", language: "fr", clients: people.slice(0, 3), file: pdf } }),
	limit: fakeApi({ ...blank, limitPerDay: 250, usedToday: 247, start: { text: "Cours annulé ce soir, désolée !", language: "fr", clients: people, file: null } }),
	nobody: fakeApi({ ...blank, start: { text: "Bonjour {{first_name}}, à bientôt.", language: "fr", clients: [people[3]], file: null } }),
	refuses: fakeApi({ ...blank, start: { text: "Cours annulé ce soir, désolée !", language: "fr", clients: [people[0]], file: null } }, true),
	unconnected: fakeApi({ ...blank, connection: null }),
	lapsed: fakeApi({ ...blank, connection: { mode: "own_number", lapsed: true } }),
	broken: fakeApi(null),
};

const none = { queued: 0, sending: 0, sent: 0, delivered: 0, read: 0, failed: 0, held_back: 0 };
const send: SendSummary = {
	id: "00000000-0000-4000-8000-0000000000a1",
	text,
	file: null,
	status: "sent",
	approved: true,
	createdAt: new Date("2026-12-20T10:05:00Z"),
	written: "Yesterday 10:05",
	counts: { ...none, sent: 2, delivered: 16, read: 21, failed: 1, held_back: 1 },
	refusedReason: null,
};
const sends: SendSummary[] = [
	{ ...send, id: "a", file: pdf, status: "waiting_approval", approved: false, counts: { ...none, queued: 12 }, createdAt: new Date("2026-12-21T09:41:00Z"), written: "Today 9:41" },
	{ ...send, id: "b", text: "Cours annulé ce soir, désolée !", status: "sending", counts: { ...none, sent: 12, queued: 28 }, refusedReason: "WhatsApp needs reconnecting, in Settings.", createdAt: new Date("2026-12-21T08:00:00Z"), written: "Today 8:00" },
	send,
	{ ...send, id: "d", text: "Promo {{first_name}} !!!", status: "refused", approved: false, counts: { ...none, queued: 9 }, refusedReason: "WhatsApp judged the content against its rules.", createdAt: new Date("2026-12-18T18:02:00Z"), written: "Fri 18 Dec 18:02" },
	{ ...send, id: "e", text: "Bonne année à toutes", file: { ...pdf, kind: "image", name: "voeux.jpg" }, status: "cancelled", counts: { ...none, queued: 40 }, createdAt: new Date("2025-12-30T18:02:00Z"), written: "30 Dec 2025" },
];

const detail: SendDetail = {
	...send,
	counts: { ...none, sent: 1, delivered: 1, read: 1, failed: 1, held_back: 1 },
	language: "fr",
	mode: "own_number",
	stalled: false,
	rows: [
		{ id: "1", names: ["Amina Benali", "Yasmine Benali"], phone: "+212600000001", status: "read", error: null, at: "Yesterday 10:21" },
		{ id: "2", names: ["Camille Laurent"], phone: "+33600000003", status: "delivered", error: null, at: "Yesterday 10:06" },
		{ id: "3", names: ["Nadia Berrada"], phone: "+212600000020", status: "sent", error: null, at: "Yesterday 10:06" },
		{ id: "4", names: ["Nora Saidi"], phone: "+212600000021", status: "failed", error: "This number isn't on WhatsApp, or can't receive it.", at: "Yesterday 10:06" },
		{ id: "5", names: [], phone: "+212600000022", status: "held_back", error: "WhatsApp held it back: this person already gets many business messages. Not charged.", at: "Yesterday 10:06" },
	],
};
const queued = { rows: detail.rows.map((row) => ({ ...row, status: "queued" as const, error: null })), counts: { ...none, queued: 5 } };
const details = {
	sent: detail,
	attached: { ...detail, file: pdf },
	"old photo": { ...detail, file: { ...pdf, kind: "image", name: "voeux.jpg" } },
	waiting: { ...detail, ...queued, status: "waiting_approval", approved: false },
	night: { ...detail, ...queued, status: "waiting_approval", approved: true },
	late: { ...detail, ...queued, status: "waiting_approval", approved: true, refusedReason: HELD.ask },
	paused: { ...detail, status: "sending", refusedReason: "WhatsApp needs reconnecting, in Settings.", counts: { ...none, sent: 3, queued: 2 } },
	refused: { ...detail, ...queued, status: "refused", refusedReason: "The text doesn't match the language you picked." },
} satisfies Record<string, SendDetail>;

/** Messages: writing one, the list, and one message's page, in each state. */
export function MessagesDemo() {
	const [sheet, setSheet] = useState<keyof typeof sheets>("blank");
	const [open, setOpen] = useState(false);
	const [opening, setOpening] = useState(0);
	const [page, setPage] = useState<keyof typeof details>("sent");
	return (
		<section className="grid grid-cols-[minmax(0,1fr)] gap-8 rounded-3xl border bg-background p-4 sm:p-6" data-testid="messages-demo">
			<h2 className="text-xl">Messages</h2>
			<div className="flex flex-wrap gap-2">
				{(Object.keys(sheets) as (keyof typeof sheets)[]).map((one) => (
					<Button
						key={one}
						variant="outline"
						data-testid={`new-message-${one}`}
						onClick={() => {
							setSheet(one);
							setOpening(opening + 1);
							setOpen(true);
						}}
					>
						New message: {one}
					</Button>
				))}
				<NewMessageSheet key={opening} open={open} onOpenChange={setOpen} api={sheets[sheet]} onSent={() => setOpen(false)} />
			</div>
			<div data-testid="messages-list">
				<SendsList sends={sends} empty={null} />
			</div>
			<SendsList sends={[]} empty={<EmptyState icon={<Message size={40} variant="Bulk" />} title="No messages yet" description="Write one, pick who gets it, and see here who received and read it." />} />
			<div className="flex flex-wrap gap-2">
				{(Object.keys(details) as (keyof typeof details)[]).map((one) => (
					<Button key={one} variant={one === page ? "default" : "outline"} data-testid={`message-page-${one}`} onClick={() => setPage(one)}>
						Page: {one}
					</Button>
				))}
			</div>
			<div className="flex flex-col gap-6" data-testid="message-page">
				<SendPage key={page} send={details[page]} />
			</div>
		</section>
	);
}
