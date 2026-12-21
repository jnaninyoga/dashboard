"use client";

import { Fragment, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { type ClientWhatsapp, setPhoneConsentAction } from "@/lib/actions/whatsapp/consent";
import { shortDay } from "@/lib/domain/clients/card";
import { type ConsentState, OK_HOW, type OkHow } from "@/lib/domain/whatsapp/consent";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { studioDateString } from "@/lib/utils/time";
import { cn } from "@/lib/utils/ui";
import { type ConsentChange } from "@/lib/whatsapp/consent";

import { ArrowDown2, Whatsapp } from "iconsax-reactjs";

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

/** "They agreed", then how: one tap more, and the agreement can be shown later. */
function AgreedMenu({ label, disabled, onPick }: { label: string; disabled: boolean; onPick: (how: OkHow) => void }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button size="sm" className="h-10 rounded-xl" disabled={disabled}>
					{label}
					<ArrowDown2 size={16} aria-hidden />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start">
				{(Object.keys(OK_HOW) as OkHow[]).map((how) => (
					<DropdownMenuItem key={how} className="min-h-10" onSelect={() => onPick(how)}>
						{OK_HOW[how]}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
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

	const { state, sharedWith } = whatsapp;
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
					{state === "agreed" ? null : (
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
			</div>
		</DocumentSection>
	);
}
