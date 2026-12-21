"use client";

import { ConnectionPanel } from "@/components/whatsapp/connection-panel";

const number = { connected: true as const, displayName: "Jnanin Yoga", displayPhone: "+212 6 00 00 00 00" };

/** WhatsApp: the connection in each state. */
export function WhatsappDemo() {
	return (
		<section className="grid grid-cols-[minmax(0,1fr)] gap-6 rounded-3xl border bg-card p-6" data-testid="whatsapp-demo">
			<h2 className="text-xl">WhatsApp</h2>
			<div className="grid gap-4">
				<ConnectionPanel settings={{ connected: false }} />
				<ConnectionPanel settings={{ ...number, mode: "own_number", limitPerDay: 250, lapsed: false }} />
				<ConnectionPanel settings={{ ...number, mode: "second_number", limitPerDay: 1000, lapsed: false }} />
				<ConnectionPanel settings={{ ...number, mode: "own_number", limitPerDay: null, lapsed: true }} />
			</div>
		</section>
	);
}
