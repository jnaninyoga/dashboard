"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MAX_PICKED, type MediaItem } from "@/lib/domain/events/media";
import { type CaptionSession, DEFAULT_HASHTAGS, eventCaption } from "@/lib/domain/social/caption";
import { INSTAGRAM_ASPECT } from "@/lib/domain/social/crop";
import { notify } from "@/lib/feedback/notify";
import { asJpeg, editUrl, savedName, saveFiles } from "@/lib/media/browser";
import { cn } from "@/lib/utils/ui";
import { captionProblem, INSTAGRAM_CAPTION_MAX } from "@/lib/validators/social";

import { Copy, Facebook, Instagram, Refresh, TickCircle } from "iconsax-reactjs";

type Network = "instagram" | "facebook";

type Prepared = { key: string; files: File[] } | { key: string; failed: true };

const count = (n: number) => n.toLocaleString("en-US");

/** What each network gets from the photos she picked. */
function what(network: Network, n: number) {
	if (network === "instagram") return n === 1 ? "One photo, at 4:5." : `A carousel of ${n} photos, each at 4:5.`;
	return n === 1 ? "One photo, as the website shows it." : `One post with ${n} photos, as the website shows them.`;
}

/**
 * Posting by hand until the dashboard posts for her: the caption drafted from the session, to copy,
 * and the photos she picks, saved as each network takes them.
 */
export function ShareKit({ session, items, siteUrl }: { session: CaptionSession & { listed: boolean }; items: MediaItem[]; siteUrl: string }) {
	const captionId = useId();
	const [network, setNetwork] = useState<Network>("instagram");
	const [off, setOff] = useState<ReadonlySet<string>>(new Set());
	const [edits, setEdits] = useState<Partial<Record<Network, string>>>({});
	const [prepared, setPrepared] = useState<Prepared | null>(null);
	const cache = useRef(new Map<string, Blob>());

	const picked = useMemo(() => items.filter((item) => !off.has(item.id)).slice(0, MAX_PICKED), [items, off]);
	const draft = eventCaption(session, { network, hashtags: DEFAULT_HASHTAGS, siteUrl });
	const caption = edits[network] ?? draft;
	const problem = captionProblem(caption, network);
	const key = `${network}:${picked.map((item) => `${item.id}@${item.socialUrl ?? item.url}`).join(",")}`;
	const files = prepared?.key === key && "files" in prepared ? prepared.files : null;
	const failed = prepared?.key === key && "failed" in prepared;

	// The photos are fetched ahead, so the tap on Save opens the phone's share sheet at once (Safari
	// refuses it after a wait).
	useEffect(() => {
		if (!session.listed || !picked.length) return;
		const controller = new AbortController();
		Promise.all(
			picked.map(async (item) => {
				const url = network === "instagram" ? (item.socialUrl ?? item.url) : item.url;
				const known = cache.current.get(`${network}:${url}`);
				if (known) return known;
				const response = await fetch(editUrl(url), { mode: "cors", signal: controller.signal });
				if (!response.ok) throw new Error(`A photo didn't load (${response.status})`);
				const blob = network === "facebook" ? await asJpeg(await response.blob()) : await response.blob();
				cache.current.set(`${network}:${url}`, blob);
				return blob;
			}),
		).then(
			(blobs) => setPrepared({ key, files: blobs.map((blob, index) => new File([blob], savedName(session.slug, index, network, blob.type), { type: blob.type })) }),
			() => (controller.signal.aborted ? undefined : setPrepared({ key, failed: true })),
		);
		return () => controller.abort();
	}, [key, network, picked, session.listed, session.slug]);

	const toggle = (item: MediaItem) => {
		if (picked.some((p) => p.id === item.id)) {
			if (picked.length === 1) return void notify.error("Keep at least one photo");
			return setOff(new Set(off).add(item.id));
		}
		if (picked.length >= MAX_PICKED) return void notify.error(`A post takes ${MAX_PICKED} photos at most`, { description: "Leave one out first." });
		const next = new Set(off);
		next.delete(item.id);
		setOff(next);
	};

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(caption);
			notify.success("Caption copied");
		} catch {
			notify.error("Couldn't copy the caption", { description: "Select the text and copy it." });
		}
	};

	const save = async () => {
		if (!files) return;
		const outcome = await saveFiles(files);
		if (outcome === "downloaded") notify.success(files.length === 1 ? "Photo downloaded" : `${files.length} photos downloaded`);
	};

	const unavailable = !session.listed ? "Once this session is on the website, you can share it." : !items.length ? "Add a photo first." : null;

	return (
		<DocumentSection
			id="share"
			title="Instagram & Facebook"
			aside={
				unavailable ? null : (
					<ToggleGroup
						type="single"
						value={network}
						onValueChange={(value) => (value ? setNetwork(value as Network) : undefined)}
						spacing={1}
						aria-label="Network"
						className="gap-1 rounded-2xl bg-card p-1 shadow-sm"
					>
						{(["instagram", "facebook"] as const).map((n) => (
							<ToggleGroupItem
								key={n}
								value={n}
								className="h-9 gap-1.5 rounded-xl px-2.5 text-sm font-medium data-[state=off]:text-secondary-foreground hover:data-[state=off]:bg-background data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
							>
								{n === "instagram" ? <Instagram size={16} className="max-[359px]:hidden" /> : <Facebook size={16} className="max-[359px]:hidden" />}
								{n === "instagram" ? "Instagram" : "Facebook"}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				)
			}
		>
			<div className="rounded-3xl border border-secondary/20 bg-card">
				{unavailable ? (
					<p className="px-6 py-10 text-center text-sm text-muted-foreground">{unavailable}</p>
				) : (
					<div className="grid gap-5 p-4 sm:p-6">
						<div className="grid gap-2">
							<ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pt-1 pb-2" aria-label="Photos in the post">
								{items.map((item) => {
									const at = picked.findIndex((p) => p.id === item.id);
									const wide = item.width / item.height > INSTAGRAM_ASPECT;
									return (
										<li key={item.id} className="shrink-0">
											<button
												type="button"
												aria-pressed={at >= 0}
												aria-label={at >= 0 ? `Photo ${at + 1} of the post. Tap to leave it out.` : "Left out. Tap to add it."}
												onClick={() => toggle(item)}
												className={cn(
													"relative block overflow-hidden rounded-xl bg-muted ring-offset-2 ring-offset-card transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
													network === "instagram" ? "h-20 w-16" : "size-20",
													at >= 0 ? "" : "opacity-40 grayscale",
												)}
											>
												{/* eslint-disable-next-line @next/next/no-img-element -- her own photo, from storage */}
												<img
													src={item.thumbUrl}
													alt=""
													draggable={false}
													className="size-full object-cover"
													style={network === "instagram" ? { objectPosition: wide ? `${item.framing * 100}% 50%` : `50% ${item.framing * 100}%` } : undefined}
												/>
												{at >= 0 ? (
													<span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">{at + 1}</span>
												) : null}
											</button>
										</li>
									);
								})}
							</ul>
							<p className="text-sm text-muted-foreground">
								{network === "instagram" ? "Instagram" : "Facebook"}: {what(network, picked.length)} Tap a photo to leave it out.
							</p>
						</div>

						<div className="grid gap-2">
							<div className="flex items-end justify-between gap-3">
								<label htmlFor={captionId} className="text-sm font-medium text-foreground">
									Caption
								</label>
								{edits[network] === undefined ? null : (
									<button
										type="button"
										onClick={() => setEdits((e) => ({ ...e, [network]: undefined }))}
										className="text-sm font-medium text-primary underline-offset-4 hover:underline"
									>
										Start again from the session
									</button>
								)}
							</div>
							<Textarea
								id={captionId}
								value={caption}
								onChange={(event) => setEdits((e) => ({ ...e, [network]: event.target.value }))}
								rows={12}
								className="max-h-112 min-h-48 rounded-2xl text-[15px] leading-relaxed"
								aria-describedby={`${captionId}-note`}
							/>
							<div id={`${captionId}-note`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm">
								<p className={problem ? "font-medium text-warning" : "text-muted-foreground"}>{problem ?? "Edit it as you like: it's yours to post."}</p>
								{network === "instagram" ? (
									<p className={cn("tabular-nums", caption.length > INSTAGRAM_CAPTION_MAX ? "font-medium text-warning" : "text-muted-foreground")}>
										{count(caption.length)} / {count(INSTAGRAM_CAPTION_MAX)}
									</p>
								) : null}
							</div>
						</div>

						<div className="grid gap-3 border-t border-border/60 pt-4 sm:flex sm:items-center sm:justify-between">
							<p className="text-sm text-muted-foreground">Copy the caption and save the photos, then post them from {network === "instagram" ? "Instagram" : "Facebook"}.</p>
							<div className="grid gap-2 min-[380px]:grid-cols-2 sm:flex">
								<Button type="button" variant="outline" onClick={() => void copy()} className="h-11 rounded-xl">
									<Copy size={18} />
									Copy caption
								</Button>
								<Button type="button" onClick={() => void save()} disabled={!files} className="h-11 rounded-xl">
									{files ? <TickCircle size={18} /> : <Refresh size={18} className={failed ? "" : "animate-spin"} />}
									{failed ? "Photos unavailable" : files ? (picked.length === 1 ? "Save the photo" : `Save ${picked.length} photos`) : "Preparing…"}
								</Button>
							</div>
						</div>
					</div>
				)}
			</div>
		</DocumentSection>
	);
}
