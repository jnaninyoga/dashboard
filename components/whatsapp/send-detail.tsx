"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { useConfirm } from "@/components/feedback/confirm";
import { Button } from "@/components/ui/button";
import { cancelSendAction, resumeSendAction, type SendDetail, type SendRow } from "@/lib/actions/whatsapp/messages";
import { type MessageStatus } from "@/lib/domain/whatsapp/delivery";
import { HELD, sendState, tally } from "@/lib/domain/whatsapp/state";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { cn } from "@/lib/utils/ui";

import { type ColumnDef } from "@tanstack/react-table";
import { Clock, CloseCircle, Edit2, Moon, Pause, Repeat, Send2 } from "iconsax-reactjs";

import { shownFile } from "./attachment-view";
import { MessageBubble, StyledText } from "./message-preview";
import { PHONE_STATUS, StatusChip } from "./status-chip";

/** Keeps the page current while WhatsApp still has something to say about it. */
function useFollow(everyMs: number | null) {
	const router = useRouter();
	useEffect(() => {
		if (!everyMs) return;
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") router.refresh();
		}, everyMs);
		return () => clearInterval(timer);
	}, [everyMs, router]);
}

const NOTICE_TONE = { active: "bg-primary/10 text-primary", warning: "bg-warning/15 text-warning", alert: "bg-destructive/10 text-destructive" } as const;

/** What the message is waiting for, or why it stopped, with what she can do about it. */
function Notice({
	icon,
	tone,
	title,
	detail,
	children,
}: {
	icon: React.ReactNode;
	tone: keyof typeof NOTICE_TONE;
	title: string;
	detail: string;
	children?: React.ReactNode;
}) {
	return (
		<div role="status" className="grid gap-4 rounded-3xl border border-secondary/20 bg-card p-5 sm:flex sm:items-center sm:justify-between sm:p-6">
			<div className="flex items-start gap-4">
				<span aria-hidden className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl", NOTICE_TONE[tone])}>
					{icon}
				</span>
				<div className="min-w-0">
					<p className="font-medium text-foreground">{title}</p>
					<p className="max-w-prose text-sm text-muted-foreground">{detail}</p>
				</div>
			</div>
			{children ? <div className="flex shrink-0 flex-wrap gap-2 max-sm:pl-15">{children}</div> : null}
		</div>
	);
}

function SendNotice({ send, left }: { send: SendDetail; left: number }) {
	const router = useRouter();
	const confirm = useConfirm();
	const [pending, startTransition] = useTransition();

	const act = (action: (id: string) => Promise<{ success?: true; error?: string; ref?: string }>, done: string, problem: string) =>
		startTransition(async () => {
			const result = await action(send.id).catch((): { error: string } => ({ error: problem }));
			if (result.error) notifyActionError(result, problem);
			else notify.success(done);
			router.refresh();
		});
	const go = (label: string) => (
		<Button className="h-11 rounded-xl" disabled={pending} onClick={() => act(resumeSendAction, "Sending", "Couldn't send it")}>
			<Send2 size={18} aria-hidden />
			{label}
		</Button>
	);
	const cancel = (label: string, title: string, description: string) => (
		<Button
			variant="outline"
			className="h-11 rounded-xl"
			disabled={pending}
			onClick={async () => {
				if (await confirm({ title, description, confirmLabel: label, cancelLabel: "Keep it", destructive: true })) act(cancelSendAction, "Nothing more goes out", "Couldn't cancel it");
			}}
		>
			{label}
		</Button>
	);

	if (send.status === "waiting_approval") {
		const stop = cancel("Cancel message", "Cancel this message?", "Nobody has got it yet, and nobody will.");
		if (send.approved && send.refusedReason === HELD.ask) {
			return (
				<Notice icon={<Clock size={24} variant="Bulk" />} tone="warning" title="Approved, and waiting for you" detail={HELD.ask}>
					{go("Send now")}
					{stop}
				</Notice>
			);
		}
		return send.approved ? (
			<Notice icon={<Moon size={24} variant="Bulk" />} tone="active" title="Approved. It goes out in the morning." detail="It was approved in the evening, so phones stay quiet until 9:00.">
				{go("Send now")}
				{stop}
			</Notice>
		) : (
			<Notice
				icon={<Clock size={24} variant="Bulk" />}
				tone="active"
				title="WhatsApp is checking this text"
				detail="It can take up to a day, and goes out by itself once approved. You can close this page."
			>
				{stop}
			</Notice>
		);
	}
	if (send.status === "sending" && (send.refusedReason || send.stalled)) {
		return (
			<Notice
				icon={<Pause size={24} variant="Bulk" />}
				tone="warning"
				title={`Paused with ${left} ${left === 1 ? "phone" : "phones"} left`}
				detail={send.refusedReason ?? "Something interrupted it. Nobody gets it twice when you resume."}
			>
				{go("Resume sending")}
				{cancel("Don't send the rest", "Leave out the rest?", `The ${left} ${left === 1 ? "phone" : "phones"} left won't get this message.`)}
			</Notice>
		);
	}
	if (send.status === "refused") {
		return (
			<Notice icon={<CloseCircle size={24} variant="Bulk" />} tone="alert" title="WhatsApp refused this text" detail={`${send.refusedReason ?? ""} Nobody got it.`.trim()}>
				<Button asChild className="h-11 rounded-xl">
					<Link href={`/messages?new=1&from=${send.id}`}>
						<Edit2 size={18} aria-hidden />
						Edit and send again
					</Link>
				</Button>
			</Notice>
		);
	}
	return null;
}

const SHOW = {
	all: () => true,
	delivered: (status: MessageStatus) => status === "delivered" || status === "read",
	read: (status: MessageStatus) => status === "read",
	failed: (status: MessageStatus) => status === "failed" || status === "held_back",
};
type Show = keyof typeof SHOW;

/** How it went, each figure a filter for the phones below. */
function Figures({ figures, show, onShow }: { figures: Record<Show, number>; show: Show; onShow: (show: Show) => void }) {
	const labels: Record<Show, string> = { all: "Phones", delivered: "Delivered", read: "Read", failed: "Didn't arrive" };
	return (
		<div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-3xl border border-secondary/20 bg-card p-1.5 sm:grid-cols-4">
			{(Object.keys(labels) as Show[]).map((one) => (
				<button
					key={one}
					type="button"
					aria-pressed={show === one}
					onClick={() => onShow(one)}
					className={cn(
						"grid gap-1 rounded-2xl px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
						show === one ? "bg-primary/10" : "hover:bg-muted/60",
					)}
				>
					<span className={cn("text-sm", show === one ? "font-medium text-primary" : "text-muted-foreground")}>{labels[one]}</span>
					<span className={cn("text-2xl leading-none font-semibold tabular-nums", one === "failed" && figures.failed > 0 && "text-destructive", !figures[one] && "text-muted-foreground")}>
						{figures[one]}
					</span>
				</button>
			))}
		</div>
	);
}

const NAMELESS = "No longer a client";

/** In a message that never went out, nobody is waiting any more. */
const phoneStatus = (row: SendRow, send: SendDetail) =>
	row.status === "queued" && (send.status === "refused" || send.status === "cancelled") ? ({ label: "Not sent", tone: "muted" } as const) : PHONE_STATUS[row.status];

const columnsFor = (send: SendDetail): ColumnDef<SendRow>[] => [
	{
		id: "names",
		header: "Client",
		accessorFn: (row) => row.names[0] ?? "",
		meta: { className: "min-w-44" },
		cell: ({ row }) => <span className={cn("font-medium whitespace-normal", !row.original.names.length && "text-muted-foreground")}>{row.original.names.join(", ") || NAMELESS}</span>,
	},
	{
		id: "phone",
		header: "Phone",
		enableSorting: false,
		cell: ({ row }) => <span className="text-muted-foreground tabular-nums">{row.original.phone}</span>,
	},
	{
		id: "status",
		header: "Status",
		accessorFn: (row) => phoneStatus(row, send).label,
		meta: { className: "w-full" },
		cell: ({ row }) => (
			<div className="grid justify-items-start gap-1">
				<StatusChip {...phoneStatus(row.original, send)} />
				{row.original.error ? <span className="max-w-md text-sm whitespace-normal text-muted-foreground">{row.original.error}</span> : null}
			</div>
		),
	},
	{
		id: "at",
		header: "When",
		enableSorting: false,
		cell: ({ row }) => <span className="text-muted-foreground tabular-nums">{row.original.status === "queued" ? "—" : row.original.at}</span>,
	},
];

/** One message: where it stands, what she wrote, and how it went on each phone. */
export function SendPage({ send }: { send: SendDetail }) {
	const [show, setShow] = useState<Show>("all");
	const { total, delivered, read, failed, left } = tally(send.counts);
	const state = sendState(send);
	const waiting = send.status === "waiting_approval";
	const paused = send.status === "sending" && (send.refusedReason !== null || send.stalled);
	useFollow(waiting ? 20_000 : send.status === "sending" && !paused ? 3000 : null);

	const columns = useMemo(() => columnsFor(send), [send]);
	const went = send.status === "sent" || send.status === "sending";
	const rows = send.rows.filter((row) => SHOW[show](row.status));
	return (
		<>
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="min-w-0 space-y-2">
					<div className="flex flex-wrap items-center gap-3">
						<h1 className="font-heading text-3xl font-medium tracking-tight text-foreground md:text-4xl">Message</h1>
						<StatusChip label={paused ? "Paused" : state.label} tone={paused ? "warning" : state.tone} />
					</div>
					<p className="flex items-center gap-1.5 text-sm text-muted-foreground">
						<Clock size={16} aria-hidden />
						Written {send.written}
					</p>
				</div>
				{send.status === "sent" || send.status === "cancelled" ? (
					<Button asChild variant="outline" className="h-11 rounded-xl">
						<Link href={`/messages?new=1&from=${send.id}`}>
							<Repeat size={18} aria-hidden />
							Use again
						</Link>
					</Button>
				) : null}
			</header>

			<SendNotice send={send} left={left} />

			<DocumentSection id="message-text" title="What it says">
				<MessageBubble language={send.language} mode={send.mode} attachment={send.file && shownFile(send.file)} className="rounded-3xl p-5 sm:p-6">
					<StyledText text={send.text} />
				</MessageBubble>
			</DocumentSection>

			<DocumentSection
				id="message-phones"
				title={went ? "How it went" : waiting ? "Who gets it" : "Who it was for"}
				aside={send.status === "sending" && !paused ? <span role="status" className="text-sm text-muted-foreground tabular-nums">{state.line}</span> : null}
			>
				{went ? <Figures figures={{ all: total, delivered, read, failed }} show={show} onShow={setShow} /> : null}
				<DataTable
					// Another filter starts from the first page again.
					key={show}
					data={rows}
					columns={columns}
					noun={{ one: "phone", many: "phones" }}
					initialSorting={[{ id: "names", desc: false }]}
					empty={<EmptyState className="py-10 sm:py-12" icon={<Send2 size={32} variant="Bulk" />} title={show === "failed" ? "It reached every phone so far" : "None yet"} />}
					renderCard={(row) => (
						<div className="grid gap-2">
							<div className="flex items-start justify-between gap-3">
								<p className={cn("min-w-0 font-medium", !row.names.length && "text-muted-foreground")}>{row.names.join(", ") || NAMELESS}</p>
								<StatusChip {...phoneStatus(row, send)} />
							</div>
							<p className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
								<span>{row.phone}</span>
								{row.status === "queued" ? null : <span>{row.at}</span>}
							</p>
							{row.error ? <p className="text-sm text-muted-foreground">{row.error}</p> : null}
						</div>
					)}
				/>
			</DocumentSection>
		</>
	);
}
