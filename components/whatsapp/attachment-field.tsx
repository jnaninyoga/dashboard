"use client";

import { useRef } from "react";

import { Button } from "@/components/ui/button";
import { sizeLabel } from "@/lib/domain/whatsapp/attachment";

import { CloseCircle, Paperclip2, Refresh } from "iconsax-reactjs";

import { KIND_ICON, KIND_LABEL } from "./attachment-view";
import { type Attached, type AttachmentControl } from "./use-attachment";

function line({ state, kind, size, progress }: Attached): string {
	const whole = sizeLabel(size);
	if (state === "failed") return "Not uploaded";
	if (state === "ready") return `${KIND_LABEL[kind]} · ${whole}`;
	if (progress === 1) return "WhatsApp is reading it…";
	return progress === 0 ? `Uploading ${whole}…` : `Uploading ${Math.round(progress * 100)}% of ${whole}`;
}

/** One photo, video or PDF with the message. It goes up while she writes the rest. */
export function AttachmentField({ attachment }: { attachment: AttachmentControl }) {
	const { file, problem, busy, pick, retry, remove } = attachment;
	const input = useRef<HTMLInputElement>(null);
	const Icon = file ? KIND_ICON[file.kind] : Paperclip2;

	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-2">
			<input
				ref={input}
				type="file"
				accept="image/*,video/*,application/pdf"
				className="sr-only"
				tabIndex={-1}
				aria-label="Photo, video or PDF"
				onChange={(event) => {
					const [chosen] = event.target.files ?? [];
					// The same file picked twice counts as a new choice.
					event.target.value = "";
					if (chosen) void pick(chosen);
				}}
			/>
			{file ? (
				<div className="relative grid gap-2 overflow-hidden rounded-2xl border bg-card p-2">
					<div className="flex items-center gap-3">
					<span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary/8 text-primary">
						{file.kind === "image" && file.src ? (
							// eslint-disable-next-line @next/next/no-img-element -- her own photo, still in this page
							<img src={file.src} alt="" className="size-full object-cover" />
						) : (
							<Icon size={26} variant="Bulk" aria-hidden />
						)}
					</span>
					<div className="min-w-0 flex-1">
						<p className="truncate text-sm font-medium">{file.name}</p>
						<p role="status" className="text-sm text-muted-foreground tabular-nums">
							{line(file)}
						</p>
					</div>
					<Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 rounded-xl text-muted-foreground" aria-label={`Remove ${file.name}`} onClick={remove}>
						<CloseCircle size={22} />
					</Button>
					</div>
					{file.state === "failed" ? (
						<div className="grid justify-items-start gap-2 px-2 pb-1">
							<p role="alert" className="text-sm font-medium text-destructive">
								{file.problem}
							</p>
							<Button type="button" variant="outline" className="h-11 rounded-xl" onClick={retry}>
								<Refresh size={18} aria-hidden />
								Try again
							</Button>
						</div>
					) : null}
					{file.state === "uploading" ? (
						<span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-primary/10">
							<span
								className="block h-full origin-left bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
								style={{ transform: `scaleX(${Math.max(0.04, file.progress)})` }}
							/>
						</span>
					) : null}
				</div>
			) : (
				<Button type="button" variant="outline" disabled={busy} className="h-11 justify-self-start rounded-xl" onClick={() => input.current?.click()}>
					{busy ? <Refresh size={18} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Paperclip2 size={18} aria-hidden />}
					{busy ? "Preparing…" : "Add a photo, video or PDF"}
				</Button>
			)}
			{problem ? (
				<p role="alert" className="text-sm font-medium text-destructive">
					{problem}
				</p>
			) : null}
		</div>
	);
}
