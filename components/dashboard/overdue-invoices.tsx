import Link from "next/link";

import { lateBy, type OverdueInvoice } from "@/lib/domain/attention/overdue";
import { OVERDUE_FILTER } from "@/lib/domain/billing/payments";
import { formatMoney } from "@/lib/utils/currency";
import { formatDay } from "@/lib/utils/time";

import { ArrowRight2 } from "iconsax-reactjs";

/** Enough to act on at a glance; the rest a tap away. */
const FIRST = 5;

/**
 * On Home: the invoices past their due date, the latest first. Each opens
 * the invoice, where she records the payment or writes to the partner.
 */
export function OverdueInvoices({ invoices, error }: { invoices: OverdueInvoice[]; error?: string }) {
	if (!invoices.length && !error) return null;
	const total = invoices.reduce((sum, invoice) => sum + Math.round(invoice.left * 100), 0) / 100;

	return (
		<section aria-labelledby="overdue-invoices" className="flex flex-col gap-4 rounded-3xl border border-secondary/20 bg-card p-5 sm:p-6">
			<div className="flex flex-col gap-1">
				<h2 id="overdue-invoices" className="font-heading text-xl font-semibold text-foreground">
					Overdue invoices
				</h2>
				<p className="text-sm text-muted-foreground">
					{error ?? `${formatMoney(total)} late on ${invoices.length} ${invoices.length === 1 ? "invoice" : "invoices"}`}
				</p>
			</div>

			{invoices.length ? (
				<ul className="-mx-2 flex flex-col divide-y divide-border">
					{invoices.slice(0, FIRST).map((invoice) => (
						<li key={invoice.id}>
							<Link
								href={`/b2b/documents/${invoice.id}`}
								className="group grid min-h-16 grid-cols-[minmax(0,1fr)_auto_auto] content-center items-center gap-x-3 rounded-2xl px-2 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{/* On a phone the name has the line to itself: partners' names are long, and amounts too. */}
								<span className="col-span-2 truncate font-semibold text-foreground group-hover:text-primary sm:col-span-1">{invoice.partner}</span>
								<span className="col-start-1 row-start-2 text-sm text-destructive">
									<span className="hidden sm:inline">Due {formatDay(invoice.dueDate, { day: "numeric", month: "short" })}, </span>
									{lateBy(invoice.daysLate)}
								</span>
								<span className="col-start-2 row-start-2 font-semibold text-foreground tabular-nums sm:row-span-2 sm:row-start-1">{formatMoney(invoice.left)}</span>
								<ArrowRight2 size={16} className="col-start-3 row-span-2 row-start-1 text-muted-foreground" aria-hidden />
							</Link>
						</li>
					))}
				</ul>
			) : null}

			{invoices.length > FIRST ? (
				<Link
					href={`/b2b/documents?status=${OVERDUE_FILTER}`}
					className="-ml-2 inline-flex min-h-10 items-center gap-1 self-start rounded-full px-2 text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				>
					Show all {invoices.length}
					<ArrowRight2 size={16} aria-hidden />
				</Link>
			) : null}
		</section>
	);
}
