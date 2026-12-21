"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { useConfirm } from "@/components/feedback/confirm";
import { FormSheet } from "@/components/form-sheet";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { type Composer, type SentFile } from "@/lib/actions/whatsapp/messages";
import { estimateCost, type Recipient } from "@/lib/domain/whatsapp/audience";
import { costLabel, limitProblem } from "@/lib/domain/whatsapp/audience-words";
import { type Language, LANGUAGE_LABELS } from "@/lib/domain/whatsapp/copy";
import { FIELDS } from "@/lib/domain/whatsapp/fields";
import { fillText, TEXT_PROBLEM, textProblem, tidyText } from "@/lib/domain/whatsapp/text";
import { notify, notifyActionError } from "@/lib/feedback/notify";

import { ArrowLeft2, ArrowRight2, MessageAdd, Refresh, Send2, Whatsapp } from "iconsax-reactjs";

import { type WhatsappApi,whatsappApi } from "./api";
import { AttachmentField } from "./attachment-field";
import { type ShownFile } from "./attachment-view";
import { AudiencePicker } from "./audience-picker";
import { FieldEditor } from "./field-editor";
import { MessageBubble, StyledText } from "./message-preview";
import { useAttachment } from "./use-attachment";
import { useAudience } from "./use-audience";

const LANGUAGES = Object.keys(LANGUAGE_LABELS) as Language[];
const EXAMPLES = Object.fromEntries(FIELDS.map((field) => [field.key, field.example]));

/** Her words and what she attached survive a call, a reload or the back button; closing the sheet lets them go. */
const DRAFT = "whatsapp-draft";
/** The dashboard drops a file that wasn't sent within a day. */
const FILE_KEPT_MS = 20 * 60 * 60 * 1000;
type Draft = { text: string; language: Language; file: SentFile | null; fileAt?: number };
const draft = {
	read: (): Draft | null => {
		try {
			const saved = JSON.parse(localStorage.getItem(DRAFT) ?? "null");
			if (typeof saved?.text !== "string" || !LANGUAGES.includes(saved.language)) return null;
			return { ...saved, file: saved.file && Date.now() - saved.fileAt < FILE_KEPT_MS ? saved.file : null };
		} catch {
			return null;
		}
	},
	// Without storage (a private window), the message just isn't kept.
	save: (change: Partial<Draft>) => {
		try {
			const next: Draft = { text: "", language: "fr", file: null, ...draft.read(), ...change };
			if (next.text.trim() || next.file) localStorage.setItem(DRAFT, JSON.stringify(next));
			else localStorage.removeItem(DRAFT);
		} catch {}
	},
	clear: () => {
		try {
			localStorage.removeItem(DRAFT);
		} catch {}
	},
};

function Problem({ id, children }: { id?: string; children: React.ReactNode }) {
	return (
		<p id={id} role="alert" className="text-sm font-medium text-destructive">
			{children}
		</p>
	);
}

/** The message on one phone after another, filled in as each will read it. */
function Preview({
	text,
	file,
	language,
	mode,
	recipients,
}: {
	text: string;
	file: ShownFile | null;
	language: Language;
	mode: "own_number" | "second_number";
	recipients: Recipient[];
}) {
	const [at, setAt] = useState(0);
	const i = Math.min(at, Math.max(0, recipients.length - 1));
	const recipient = recipients[i];
	return (
		<section aria-label="Preview" className="grid grid-cols-[minmax(0,1fr)] gap-3">
			<div className="flex min-h-10 items-center justify-between gap-3">
				<h3 className="min-w-0 truncate font-sans text-sm font-semibold" aria-live="polite">
					{recipient ? `Preview for ${recipient.names[0]}` : "Preview, with made-up details"}
				</h3>
				{recipients.length > 1 ? (
					<div className="flex shrink-0 items-center gap-1">
						<span className="pr-1 text-sm text-muted-foreground tabular-nums">
							{i + 1} of {recipients.length}
						</span>
						<Button type="button" variant="outline" size="icon" className="size-10 rounded-xl" aria-label="Previous person" disabled={i === 0} onClick={() => setAt(i - 1)}>
							<ArrowLeft2 size={18} />
						</Button>
						<Button
							type="button"
							variant="outline"
							size="icon"
							className="size-10 rounded-xl"
							aria-label="Next person"
							disabled={i === recipients.length - 1}
							onClick={() => setAt(i + 1)}
						>
							<ArrowRight2 size={18} />
						</Button>
					</div>
				) : null}
			</div>
			<MessageBubble language={language} mode={mode} attachment={file}>
				<StyledText text={fillText(tidyText(text), recipient?.fields ?? EXAMPLES)} />
			</MessageBubble>
		</section>
	);
}

/**
 * New message: what she writes, who gets it, and how it reads on their
 * phone, on one scrolling form. Starts blank, for one client (`to`), or from
 * an earlier message (`from`). Mount it with a new `key` each time it opens.
 */
export function NewMessageSheet({
	open,
	onOpenChange,
	onSent,
	to,
	from,
	api = whatsappApi,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSent: (sendId: string) => void;
	to?: string;
	from?: string;
	api?: WhatsappApi;
}) {
	const formId = useId();
	const confirm = useConfirm();
	const editor = useRef<HTMLElement>(null);
	const audienceSection = useRef<HTMLElement>(null);
	// One id per opening: pressing Send again after a lost answer never sends twice.
	const [sendId] = useState(() => crypto.randomUUID());
	const [composer, setComposer] = useState<Composer | null>(null);
	const [loadProblem, setLoadProblem] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [text, setText] = useState("");
	const [language, setLanguage] = useState<Language>("fr");
	const [tried, setTried] = useState(false);
	const [sending, setSending] = useState(false);
	const audience = useAudience(api, text);
	const attachment = useAttachment(api.upload, (file) => draft.save({ file, fileAt: Date.now() }));
	const { file } = attachment;
	const { chosen, people, recipients, newPhones, checking } = audience;

	const begin = useRef((started: Composer) => {
		const kept = started.start.text ? null : draft.read();
		setComposer(started);
		setText(kept?.text ?? started.start.text);
		setLanguage(kept?.language ?? started.start.language);
		attachment.start(kept ? kept.file : started.start.file);
		audience.start(started.start.clients);
	});
	useEffect(() => {
		if (!open) return;
		let live = true;
		api.composer({ to, from }).then(
			(result) => {
				if (!live) return;
				if (result.data) begin.current(result.data);
				else setLoadProblem(true);
			},
			() => live && setLoadProblem(true),
		);
		return () => {
			live = false;
		};
	}, [api, open, to, from, attempt]);

	const write = (next: string, nextLanguage: Language) => {
		setText(next);
		setLanguage(nextLanguage);
		draft.save({ text: next, language: nextLanguage });
	};
	const connection = composer?.connection;
	const ready = connection && !connection.lapsed;
	const close = () => {
		// Only words she had in front of her: a form that never opened keeps them for next time.
		if (ready) draft.clear();
		onOpenChange(false);
	};
	const wording = textProblem(text);
	const tooMany = composer ? limitProblem(newPhones, composer) : null;
	const nobody = !people.length
		? "Pick who gets it: a group, or clients by name."
		: chosen.length
			? null
			: recipients.length
				? "Tick at least one phone."
				: "Nobody you picked can get it yet.";
	const start = composer?.start;
	const dirty =
		!!start && (text !== start.text || file?.id !== start.file?.id || attachment.busy || (text !== "" && language !== start.language) || people.map((p) => p.id).join() !== start.clients.map((p) => p.id).join());
	const phones = `${chosen.length} ${chosen.length === 1 ? "phone" : "phones"}`;

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (sending || checking || attachment.busy) return;
		setTried(true);
		if (wording) {
			editor.current?.querySelector<HTMLElement>("[role=textbox]")?.focus();
			return;
		}
		if (file?.state === "failed") {
			// It says why, with Try again: nothing goes out without the file she meant to send.
			editor.current?.scrollIntoView({ block: "end", behavior: "smooth" });
			return;
		}
		if (nobody || tooMany) {
			audienceSection.current?.scrollIntoView({ block: "start", behavior: "smooth" });
			return;
		}
		const withFile = file ? ` With ${file.kind === "document" ? file.name : `your ${file.kind === "image" ? "photo" : "video"}`}.` : "";
		const sure = await confirm({
			title: `Send to ${phones} on WhatsApp?`,
			description: `${chosen.length === 1 ? "It goes to their own chat." : "Each gets it in their own chat."}${withFile} Price: ${costLabel(estimateCost(chosen))}. WhatsApp checks a new text before it goes out.`,
			confirmLabel: "Send",
			cancelLabel: "Not yet",
		});
		if (!sure) return;
		setSending(true);
		const result = await api
			.send({ id: sendId, text, language, fileId: file?.id ?? null, clientIds: chosen.flatMap((recipient) => recipient.clientIds) })
			.catch((error: unknown) => {
				notify.error("Couldn't reach the dashboard", { description: "Check the connection, then press Send again: it never goes twice.", error });
				return null;
			});
		setSending(false);
		if (!result) return;
		if (!result.data) {
			notifyActionError(result, "Couldn't send the message");
			audience.recheck();
			return;
		}
		draft.clear();
		if (result.data.status === "waiting_approval") notify.info("WhatsApp is checking your message", "It goes out as soon as it's approved.");
		else notify.success(`Sending to ${phones}`);
		onSent(result.data.sendId);
	};

	return (
		<FormSheet
			open={open}
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			icon={<MessageAdd size={28} variant="Bulk" />}
			title="New message"
			description="One WhatsApp message each, with their own details."
			busy={sending}
			dirty={dirty}
			className="data-[vaul-drawer-direction=right]:sm:max-w-xl"
			footer={
				composer && !ready ? null : (
					<Button type="submit" form={formId} disabled={!ready || checking || sending || attachment.busy} className="h-11 min-w-40 rounded-xl font-semibold tabular-nums">
						{sending || checking || attachment.busy ? <Refresh size={18} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Send2 size={18} aria-hidden />}
						{sending ? "Sending…" : attachment.busy ? "Uploading…" : checking ? "Checking…" : chosen.length ? `Send to ${phones}` : "Send"}
					</Button>
				)
			}
		>
			{loadProblem && !composer ? (
				<EmptyState
					className="my-2 py-10 sm:py-14"
					icon={<Whatsapp size={36} variant="Bulk" />}
					title="Couldn't open New message"
					description="Check the connection and try again."
					action={
						<Button
							type="button"
							className="h-11 rounded-xl"
							onClick={() => {
								setLoadProblem(false);
								setAttempt(attempt + 1);
							}}
						>
							Try again
						</Button>
					}
				/>
			) : !composer ? (
				<div role="status" aria-label="Opening New message" className="grid gap-4 py-2">
					<Skeleton className="h-10 w-full rounded-xl" />
					<Skeleton className="h-32 w-full rounded-2xl" />
					<Skeleton className="h-10 w-3/4 rounded-full" />
					<Skeleton className="mt-4 h-11 w-full rounded-xl" />
				</div>
			) : !ready ? (
				<EmptyState
					className="my-2 py-10 sm:py-14"
					icon={<Whatsapp size={36} variant="Bulk" />}
					title={connection ? "WhatsApp needs reconnecting" : "Connect WhatsApp first"}
					description={connection ? "Nothing can go out until your number is connected again." : "Your messages go out from your own number, once it's connected."}
					action={
						<Button asChild className="h-11 rounded-xl">
							<Link href="/settings/whatsapp">Open WhatsApp settings</Link>
						</Button>
					}
				/>
			) : (
				<form id={formId} onSubmit={submit} noValidate className="grid grid-cols-[minmax(0,1fr)] gap-8 py-2">
					<section aria-labelledby={`${formId}-message`} ref={editor} className="grid grid-cols-[minmax(0,1fr)] gap-3">
						<div className="flex items-center justify-between gap-3">
							<h3 id={`${formId}-message`} className="font-sans text-sm font-semibold">
								Message
							</h3>
							<Select value={language} onValueChange={(next) => write(text, next as Language)}>
								<SelectTrigger aria-label="Language of the message" className="rounded-xl bg-card data-[size=default]:h-10">
									<SelectValue />
								</SelectTrigger>
								<SelectContent position="popper" align="end" className="rounded-xl">
									{LANGUAGES.map((one) => (
										<SelectItem key={one} value={one} className="min-h-10">
											{LANGUAGE_LABELS[one]}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<FieldEditor
							id={`${formId}-text`}
							labelledBy={`${formId}-message`}
							describedBy={tried && wording ? `${formId}-wording` : undefined}
							value={text}
							onChange={(next) => write(next, language)}
							invalid={tried && wording !== null}
							dir={language === "ar" ? "rtl" : "ltr"}
						/>
						{tried && wording ? <Problem id={`${formId}-wording`}>{TEXT_PROBLEM[wording]}</Problem> : null}
						<AttachmentField attachment={attachment} />
					</section>

					<section aria-labelledby={`${formId}-to`} ref={audienceSection} className="grid scroll-mt-4 grid-cols-[minmax(0,1fr)] gap-3">
						<h3 id={`${formId}-to`} className="font-sans text-sm font-semibold">
							To
						</h3>
						{tried && nobody && !checking ? <Problem>{nobody}</Problem> : null}
						{tooMany ? <Problem>{tooMany}</Problem> : null}
						<AudiencePicker
							api={api}
							audience={audience}
							lists={composer.lists}
							onLists={(lists) => setComposer({ ...composer, lists })}
							labelledBy={`${formId}-to`}
						/>
					</section>

					{text.trim() || file ? <Preview text={text} file={file} language={language} mode={connection.mode} recipients={chosen} /> : null}
				</form>
			)}
		</FormSheet>
	);
}
