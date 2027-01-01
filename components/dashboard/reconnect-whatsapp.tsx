import Link from "next/link";

import { Warning2 } from "iconsax-reactjs";

/** On Home, above everything: Meta refuses the connection, so her messages don't go out. */
export function ReconnectWhatsapp() {
	return (
		<section aria-labelledby="whatsapp-stopped" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl border border-warning/40 bg-card p-5 sm:p-6">
			<Warning2 size={28} variant="Bulk" className="shrink-0 text-warning" aria-hidden />
			<div className="min-w-0 flex-1 basis-56">
				<h2 id="whatsapp-stopped" className="font-heading text-xl font-semibold text-foreground">
					WhatsApp needs reconnecting
				</h2>
				<p className="text-sm text-muted-foreground">No message goes out until it is. The ones waiting are kept.</p>
			</div>
			<Link
				href="/settings/whatsapp"
				className="inline-flex h-11 items-center rounded-full bg-primary/10 px-5 font-semibold text-primary outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
			>
				Reconnect
			</Link>
		</section>
	);
}
