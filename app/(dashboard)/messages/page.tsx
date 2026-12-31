import { EmptyState } from "@/components/empty-state";
import { NewMessage } from "@/components/whatsapp/new-message";
import { SendsList } from "@/components/whatsapp/sends-list";
import { getSendsAction } from "@/lib/actions/whatsapp/messages";

import { Message } from "iconsax-reactjs";

/** For the actions of this page, which write to every phone. Without it the platform's default may cut a send short. */
export const maxDuration = 300;

/** What she sent to her clients on WhatsApp, the newest first, and how it went. */
export default async function MessagesPage() {
	const { data, error } = await getSendsAction();
	if (error) throw new Error(error);

	return (
		<>
			<header className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
				<div className="space-y-1">
					<h1 className="font-heading text-3xl font-medium tracking-tight text-foreground md:text-4xl">Messages</h1>
					<p className="text-md text-muted-foreground">One WhatsApp message to many clients, each in their own chat.</p>
				</div>
				<NewMessage />
			</header>

			<SendsList
				sends={data ?? []}
				empty={
					<EmptyState
						icon={<Message size={40} variant="Bulk" />}
						title="No messages yet"
						description="Write one, pick who gets it, and see here who received and read it."
					/>
				}
			/>
		</>
	);
}
