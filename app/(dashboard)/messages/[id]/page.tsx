import Link from "next/link";
import { notFound } from "next/navigation";

import { SendPage } from "@/components/whatsapp/send-detail";
import { getSendAction } from "@/lib/actions/whatsapp/messages";

import { ArrowLeft } from "iconsax-reactjs";

/** For the actions of this page, which write to every phone. Without it the platform's default may cut a send short. */
export const maxDuration = 300;

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const { data: send, error, ref } = await getSendAction(id);
	if (ref) throw new Error(error);
	if (!send) notFound();

	return (
		<>
			<Link
				href="/messages"
				className="-ml-2 flex h-10 w-fit items-center gap-2 rounded-full px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
			>
				<ArrowLeft size={18} />
				Messages
			</Link>
			<SendPage send={send} />
		</>
	);
}
