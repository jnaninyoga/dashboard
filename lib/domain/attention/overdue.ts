// The invoices she should chase: on Home, and later in the morning brief.

import { documentName } from "@/lib/domain/billing/document-name";
import { documentAmounts, isOverdue } from "@/lib/domain/billing/payments";
import { daysBetween } from "@/lib/utils/time";

type Invoice = Parameters<typeof documentAmounts>[0] & {
	id: string;
	documentNumber?: string | null;
	dueDate?: string | null;
	partner?: { companyName: string } | null;
};

export type OverdueInvoice = { id: string; name: string; partner: string; left: number; dueDate: string; daysLate: number };

/** What's past its due date on `today` (a studio day) and still owes money: the latest first, then the largest. */
export function overdueInvoices(documents: Invoice[], today: string): OverdueInvoice[] {
	return documents
		.filter((doc) => isOverdue(doc, today))
		.map((doc) => ({
			id: doc.id,
			name: documentName(doc),
			partner: doc.partner?.companyName ?? documentName(doc),
			left: documentAmounts(doc).due,
			dueDate: doc.dueDate!,
			daysLate: daysBetween(doc.dueDate!, today),
		}))
		.filter((invoice) => invoice.left > 0)
		.sort((a, b) => b.daysLate - a.daysLate || b.left - a.left);
}

/** "11 days late". */
export function lateBy(days: number): string {
	return `${days} ${days === 1 ? "day" : "days"} late`;
}
