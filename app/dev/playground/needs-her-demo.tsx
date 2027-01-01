"use client";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { HealthAlertList } from "@/components/clients/health-alert-list";
import { NewRequests } from "@/components/dashboard/new-requests";
import { OverdueInvoices } from "@/components/dashboard/overdue-invoices";
import { ReconnectWhatsapp } from "@/components/dashboard/reconnect-whatsapp";
import { type RequestView } from "@/lib/actions/requests/queries";
import { type HealthLog } from "@/lib/types";

// What Home says needs her, in every state, with made-up people.
const invoice = (id: string, partner: string, left: number, dueDate: string, daysLate: number) => ({ id, name: `FA-2026-0${id}`, partner, left, dueDate, daysLate });
const invoices = [
	invoice("1", "Riad Test", 4500, "2026-12-02", 30),
	invoice("2", "Hôtel & Spa Test des Jardins de la Palmeraie", 128750.5, "2026-12-18", 14),
	invoice("3", "Test Company", 900, "2026-12-31", 1),
];
const booking = (id: string, name: string, choiceLabel: string, received: string) =>
	({ id, ref: null, kind: "card", choiceKey: null, choiceLabel, name, phone: "+212600000001", email: null, message: null, lang: "fr", status: "new", clientId: null, erasedAt: null, sessionId: null, partySize: 1, source: "website", paidAt: null, arrivedWhenFull: false, client: null, received }) as unknown as RequestView;
export const demoAlerts = [
	{ id: "a1", clientId: "c", category: "physical", condition: "Asthma", treatment: "Keeps an inhaler in her bag", severity: "warning", isAlert: true, startDate: "2026-09-01", endDate: null },
	{ id: "a2", clientId: "c", category: "physical", condition: "Recent knee surgery", treatment: null, severity: "critical", isAlert: true, startDate: "2026-11-12", endDate: null },
] as HealthLog[];

export function NeedsHerDemo() {
	return (
		<section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6" data-testid="needs-her-demo">
			<h2 className="text-xl">What needs her</h2>
			<ReconnectWhatsapp />
			<NewRequests requests={[booking("1", "Amina Test", "Start To Align (1 500 Dh)", "Today 9:41"), booking("2", "Basma Test", "Cours d'essai", "Tue 29 Dec 18:02")]} count={2} waiting="The oldest has been waiting 3 days." />
			<NewRequests requests={[]} count={0} error="Couldn't load the requests" />
			<OverdueInvoices invoices={invoices} />
			<OverdueInvoices invoices={[invoice("1", "Riad Test", 4500, "2026-12-31", 1), ...["2", "3", "4", "5", "6"].map((n) => invoice(n, `Partner ${n}`, 1000, "2026-12-31", 1))]} />
			<OverdueInvoices invoices={[]} error="Couldn't load the overdue invoices" />
			<DocumentSection id="demo-health" title="Health alerts for Chadia Test" aside={<a href="#demo-health-title" className="-mr-2 flex h-10 items-center rounded-full px-2 text-sm font-semibold text-primary">Open profile</a>}>
				<HealthAlertList alerts={demoAlerts} className="rounded-3xl border border-secondary/20 bg-card p-4 sm:p-5" />
			</DocumentSection>
		</section>
	);
}
