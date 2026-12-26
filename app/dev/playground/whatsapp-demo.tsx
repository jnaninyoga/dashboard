"use client";

import { ClientForm } from "@/components/clients/form";
import { WhatsappSection } from "@/components/clients/profile/whatsapp";
import { ConnectionPanel } from "@/components/whatsapp/connection-panel";
import { type ClientWhatsapp } from "@/lib/actions/whatsapp/consent";

const number = { connected: true as const, displayName: "Jnanin Yoga", displayPhone: "+212 6 00 00 00 00", signup: null };

// Not real ids: the button appears, Meta would refuse it.
const signup = { appId: "0", configId: "0", version: "v27.0" };

const client = "00000000-0000-0000-0000-000000000000";
const phone: ClientWhatsapp = { state: "not_asked", okAt: null, okHow: null, stopAt: null, sharedWith: [], phoneUsable: true, messages: [] };
const family = [
	{ id: "1", fullName: "Yasmine Benali" },
	{ id: "2", fullName: "Adam Benali" },
];

const messages: ClientWhatsapp["messages"] = [
	{ sendId: "a", text: "Bonjour Salma, il vous reste 3 séances sur Carte 10, valable jusqu'au 15 janvier.", status: "read", createdAt: new Date("2026-12-18T10:00:00Z") },
	{ sendId: "b", text: "Cours annulé ce soir, désolée !", status: "delivered", createdAt: new Date("2026-12-10T10:00:00Z") },
];

/** WhatsApp: the connection and a phone's agreement, in each state. */
export function WhatsappDemo() {
	return (
		<section className="grid grid-cols-[minmax(0,1fr)] gap-6 rounded-3xl border bg-card p-6" data-testid="whatsapp-demo">
			<h2 className="text-xl">WhatsApp</h2>
			<div className="grid gap-4">
				<ConnectionPanel settings={{ connected: false, signup: null }} />
				<ConnectionPanel settings={{ connected: false, signup }} />
				<ConnectionPanel settings={{ ...number, mode: "own_number", limitPerDay: 250, lapsed: false }} />
				<ConnectionPanel settings={{ ...number, mode: "second_number", limitPerDay: 1000, lapsed: false }} />
				<ConnectionPanel settings={{ ...number, mode: "own_number", limitPerDay: null, lapsed: true, signup }} />
			</div>
			<div className="grid max-w-md gap-8" data-testid="whatsapp-agreement">
				<WhatsappSection clientId={client} whatsapp={phone} />
				<WhatsappSection
					clientId={client}
					whatsapp={{ ...phone, state: "agreed", okAt: new Date("2026-12-03T10:00:00Z"), okHow: "in_person", sharedWith: family, messages }}
				/>
				<WhatsappSection clientId={client} whatsapp={{ ...phone, state: "stopped", stopAt: new Date("2026-12-05T10:00:00Z") }} />
				<WhatsappSection clientId={client} whatsapp={{ ...phone, phoneUsable: false }} />
				<WhatsappSection clientId={client} />
			</div>
			<div data-testid="whatsapp-form">
				<ClientForm
					mode="edit"
					discounts={[]}
					initialData={{ id: client, fullName: "Salma Benali", phone: "+212600000000", whatsappOk: true, whatsappOkHow: "in_person" }}
				/>
			</div>
			<div data-testid="whatsapp-form-stopped">
				<ClientForm
					mode="edit"
					discounts={[]}
					initialData={{ id: client, fullName: "Salma Benali", phone: "+212600000000", whatsappOk: false }}
					whatsappStoppedAt={new Date("2026-12-05T10:00:00Z")}
				/>
			</div>
		</section>
	);
}
