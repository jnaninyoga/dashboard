import { type Metadata } from "next";

import { ConnectionPanel } from "@/components/whatsapp/connection-panel";
import { getWhatsappSettingsAction } from "@/lib/actions/whatsapp/connection";

export const metadata: Metadata = { title: "WhatsApp — JnaninYoga" };

export default async function WhatsappSettingsPage() {
	const { data, error, ref } = await getWhatsappSettingsAction();

	return (
		<>
			<header className="space-y-1">
				<h1 className="font-heading text-3xl font-medium tracking-tight text-foreground md:text-4xl">WhatsApp</h1>
				<p className="text-md text-muted-foreground">The number your messages to clients come from.</p>
			</header>

			{data ? (
				<ConnectionPanel settings={data} className="max-w-xl" />
			) : (
				<p className="max-w-xl rounded-2xl border bg-card p-5 text-sm text-foreground">
					{error}. Reload the page; if it stays, report code {ref}.
				</p>
			)}
		</>
	);
}
