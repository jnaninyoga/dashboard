"use client";

import { Fragment, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { Button } from "@/components/ui/button";
import { AgreedMenu } from "@/components/whatsapp/agreed-menu";
import { PHONE_STATUS, StatusChip } from "@/components/whatsapp/status-chip";
import { type ClientWhatsapp, setPhoneConsentAction } from "@/lib/actions/whatsapp/consent";
import { shortDay } from "@/lib/domain/clients/card";
import { type ConsentState, type OkHow } from "@/lib/domain/whatsapp/consent";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { studioDateString } from "@/lib/utils/time";
import { cn } from "@/lib/utils/ui";
import { type ConsentChange } from "@/lib/whatsapp/consent";

import { MessageAdd, Whatsapp } from "iconsax-reactjs";

const ICON: Record<ConsentState, string> = {
	agreed: "bg-primary/8 text-primary",
	stopped: "bg-warning/15 text-warning",
	not_asked: "bg-muted text-muted-foreground",
};

const SUMMARY: Record<ConsentState, [title: string, detail: string]> = {
	agreed: ["Agreed to your messages", "What you send from the dashboard can reach this phone."],
	stopped: ["Asked to stop", "Nothing is sent to this phone until they say yes again."],
	not_asked: ["Not asked yet", "Nothing is sent to this phone until they say yes. Only mark people who told you."],
};

const HOW_AFTER_DATE: Record<OkHow, string> = { in_person: "in person", whatsapp: "on WhatsApp", form: "on a form" };

/** When they answered, and how: "3 Dec, in person". */
function answeredOn({ state, okAt, okHow, stopAt }: ClientWhatsapp): string | null {
	const at = state === "agreed" ? okAt : state === "stopped" ? stopAt : null;
	if (!at) return null;
	const day = shortDay(studioDateString(new Date(at)));
	return state === "agreed" && okHow ? `${day}, ${HOW_AFTER_DATE[okHow]}` : day;
}

/** Whether her WhatsApp messages can go to this client's phone, and who else holds it. */
export function WhatsappSection({ clientId, whatsapp }: { clientId: string; whatsapp?: ClientWhatsapp }) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();

	const save = (change: ConsentChange, done: string) =>
		startTransition(async () => {
			const result = await setPhoneConsentAction(clientId, change);
			if (result.error) {
				notifyActionError(result, "Couldn't save the agreement");
				return;
			}
			notify.success(done);
			router.refresh();
		});
	const agreed = (how: OkHow) => save({ agreed: true, how }, "Agreement saved");

	if (!whatsapp?.phoneUsable) {
		return (
			<DocumentSection id="whatsapp" title="WhatsApp">
				<p className="rounded-2xl border bg-card px-5 py-6 text-center text-sm text-muted-foreground">
					{whatsapp ? "This phone can't receive WhatsApp. Check the number in Edit." : "Couldn't read this phone's agreement. Reload the page to try again."}
				</p>
			</DocumentSection>
		);
	}

	const { state, sharedWith, messages } = whatsapp;
	const [title, detail] = SUMMARY[state];
	const answered = answeredOn(whatsapp);

	return (
		<DocumentSection
			id="whatsapp"
			title="WhatsApp"
			aside={answered ? <span className="text-sm text-muted-foreground tabular-nums">{answered}</span> : null}
		>
			<div className="grid gap-4 rounded-2xl border bg-card px-5 py-4">
				<div className="flex items-start gap-3">
					<span aria-hidden className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl", ICON[state])}>
						<Whatsapp size={24} variant="Bulk" />
					</span>
					<div className="min-w-0 flex-1">
						<p className="font-medium text-foreground">{title}</p>
						<p className="text-sm text-muted-foreground">{detail}</p>
						{sharedWith.length ? (
							<p className="pt-2 text-sm text-muted-foreground">
								Shared with{" "}
								{sharedWith.map((client, i) => (
									<Fragment key={client.id}>
										{i ? (i === sharedWith.length - 1 ? " and " : ", ") : null}
										<Link href={`/clients/${client.id}`} className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">
											{client.fullName}
										</Link>
									</Fragment>
								))}
								. It counts for them too.
							</p>
						) : null}
					</div>
				</div>
				<div className="flex flex-wrap gap-2">
					{state === "agreed" ? (
						<Button asChild size="sm" className="h-10 rounded-xl">
							<Link href={`/messages?new=1&to=${clientId}`}>
								<MessageAdd size={18} aria-hidden />
								Send a message
							</Link>
						</Button>
					) : (
						<AgreedMenu label={state === "stopped" ? "They agreed again" : "They agreed"} disabled={pending} onPick={agreed} />
					)}
					{state === "stopped" ? null : (
						<Button
							variant="outline"
							size="sm"
							className="h-10 rounded-xl"
							disabled={pending}
							onClick={() => save({ agreed: false, stopped: true }, "Nothing more is sent to this phone")}
						>
							They asked to stop
						</Button>
					)}
					{state === "agreed" ? (
						<Button
							variant="ghost"
							size="sm"
							className="h-10 rounded-xl text-muted-foreground"
							disabled={pending}
							onClick={() => save({ agreed: false, stopped: false }, "Agreement removed")}
						>
							Marked by mistake
						</Button>
					) : null}
				</div>
				{messages.length ? (
					<div className="-mx-5 -mb-4 border-t">
						<h3 className="px-5 pt-3 pb-1 font-sans text-sm font-semibold">Last messages</h3>
						<ul className="divide-y divide-border/60">
							{messages.map((message) => (
								<li key={message.sendId}>
									<Link
										href={`/messages/${message.sendId}`}
										className="grid gap-1.5 px-5 py-3 transition-colors outline-none last:rounded-b-2xl hover:bg-muted/60 focus-visible:bg-muted/60"
									>
										<span className="line-clamp-2 text-sm text-foreground">{message.text}</span>
										<span className="flex items-center justify-between gap-3">
											<StatusChip {...PHONE_STATUS[message.status]} />
											<span className="text-sm text-muted-foreground tabular-nums">{shortDay(studioDateString(new Date(message.createdAt)))}</span>
										</span>
									</Link>
								</li>
							))}
						</ul>
					</div>
				) : null}
			</div>
		</DocumentSection>
	);
}
