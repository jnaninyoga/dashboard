"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { DocumentSection } from "@/components/b2b/documents/document-section";
import { PhotoFraming } from "@/components/events/photo-framing";
import { useConfirm } from "@/components/feedback/confirm";
import { RowActionsTrigger } from "@/components/row-actions-trigger";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { addMediaAction, prepareMediaUploadAction, publishMediaAction, removeMediaAction, reorderMediaAction } from "@/lib/actions/event-media";
import { type MediaItem, storageLine } from "@/lib/domain/events/media";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { notifyWebsite } from "@/lib/feedback/website";
import { makePhotoFiles, putFile } from "@/lib/media/browser";
import { cn } from "@/lib/utils/ui";

import { ArrowDown, ArrowUp, Crop, Gallery, GalleryAdd, Refresh, Trash } from "iconsax-reactjs";
import { MotionConfig, Reorder, useDragControls } from "motion/react";

type Adding = { index: number; total: number; progress: number };

const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

const sameOrder = (a: MediaItem[], b: MediaItem[]) => a.length === b.length && a.every((item, i) => item.id === b[i].id);

/**
 * The session's photos, in her order: the first is the cover on the website and on Instagram.
 * Her browser makes each photo's files and uploads them straight to storage.
 */
export function EventMedia({ sessionId, items, storageUsed, cancelled }: { sessionId: string; items: MediaItem[]; storageUsed: number; cancelled: boolean }) {
	const router = useRouter();
	const input = useRef<HTMLInputElement>(null);
	const [order, setOrder] = useState(items);
	const [adding, setAdding] = useState<Adding | null>(null);
	const [framing, setFraming] = useState<MediaItem | null>(null);
	const [saving, setSaving] = useState(false);
	const storage = storageLine(storageUsed);
	const full = storage.level === "full";

	// The server's list wins whenever it changes (after a save, or in another tab).
	const [seen, setSeen] = useState(items);
	if (items !== seen) {
		setSeen(items);
		setOrder(items);
	}

	const saveOrder = async (next: MediaItem[]) => {
		if (sameOrder(next, items)) return;
		setSaving(true);
		const result = await reorderMediaAction(
			sessionId,
			next.map((item) => item.id),
		);
		setSaving(false);
		if (result.error) {
			setOrder(items);
			return void notifyActionError(result, "Couldn't save the order");
		}
		notifyWebsite(result.website);
		router.refresh();
	};

	const move = (index: number, by: -1 | 1) => {
		const next = [...order];
		const [item] = next.splice(index, 1);
		next.splice(index + by, 0, item);
		setOrder(next);
		void saveOrder(next);
	};

	const add = async (files: File[]) => {
		if (!files.length) return;
		let added = 0;
		for (const [index, file] of files.entries()) {
			setAdding({ index, total: files.length, progress: 0 });
			let made: Awaited<ReturnType<typeof makePhotoFiles>>;
			try {
				made = await makePhotoFiles(file);
			} catch {
				notify.error("This photo can't be read", { description: `${file.name}: try a JPEG.` });
				continue;
			}
			const blobs = { main: made.main, thumb: made.thumb, social: made.social };
			const prepared = await prepareMediaUploadAction(sessionId, [
				{ role: "main", type: made.type, size: made.main.size },
				{ role: "thumb", type: made.type, size: made.thumb.size },
				{ role: "social", type: "image/jpeg", size: made.social.size },
			]);
			if (prepared.error || !prepared.data) {
				notifyActionError(prepared, "Couldn't add the photo");
				break;
			}
			const total = made.main.size + made.thumb.size + made.social.size;
			const sent = { main: 0, thumb: 0, social: 0 };
			try {
				await Promise.all(
					prepared.data.uploads.map((upload) =>
						putFile(upload.url, blobs[upload.role], (fraction) => {
							sent[upload.role] = fraction * blobs[upload.role].size;
							setAdding({ index, total: files.length, progress: (sent.main + sent.thumb + sent.social) / total });
						}),
					),
				);
			} catch (error) {
				notify.error("Couldn't upload the photo", { description: error instanceof Error ? error.message : undefined });
				break;
			}
			const result = await addMediaAction(sessionId, { id: prepared.data.id, type: made.type, width: made.width, height: made.height, framing: 0.5 }, { rebuild: false });
			if (result.error) {
				notifyActionError(result, "Couldn't add the photo");
				break;
			}
			added++;
		}
		setAdding(null);
		if (!added) return;
		notify.success(added === 1 ? "Photo added" : `${added} photos added`);
		const published = await publishMediaAction(sessionId);
		notifyWebsite(published.website);
		router.refresh();
	};

	const pick = () => input.current?.click();
	const busy = adding !== null;

	return (
		<DocumentSection
			id="media"
			title="Photos"
			aside={
				cancelled ? null : (
					<Button size="sm" onClick={pick} disabled={busy || full} className="h-10 rounded-full">
						{busy ? <Refresh size={18} className="animate-spin" /> : <GalleryAdd size={18} />}
						Add photos
					</Button>
				)
			}
		>
			<input
				ref={input}
				type="file"
				accept="image/*"
				multiple
				className="sr-only"
				tabIndex={-1}
				aria-hidden
				onChange={(event) => {
					const files = [...(event.target.files ?? [])];
					event.target.value = "";
					void add(files);
				}}
			/>
			<div className="rounded-3xl border border-secondary/20 bg-card">
				{order.length ? (
					<MotionConfig reducedMotion="user">
						<Reorder.Group as="ol" axis="y" values={order} onReorder={setOrder} className="divide-y divide-border/60" aria-busy={saving}>
							{order.map((item, index) => (
								<MediaRow
									key={item.id}
									item={item}
									index={index}
									count={order.length}
									cancelled={cancelled}
									onDrop={() => void saveOrder(order)}
									onMove={(by) => move(index, by)}
									onFrame={() => setFraming(item)}
								/>
							))}
						</Reorder.Group>
					</MotionConfig>
				) : cancelled ? (
					<p className="px-6 py-10 text-center text-sm text-muted-foreground">No photos.</p>
				) : (
					<button
						type="button"
						onClick={pick}
						disabled={busy || full}
						className="flex w-full flex-col items-center gap-2 rounded-3xl px-6 py-10 text-center text-muted-foreground transition-colors hover:bg-secondary/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none"
					>
						<Gallery size={36} variant="Bulk" className="text-primary/70" />
						<span className="font-medium text-foreground">Add photos</span>
						<span className="max-w-sm text-sm">The first one is the cover on the website and on Instagram. You can add several at once.</span>
					</button>
				)}
				{adding ? (
					<div className="border-t border-border/60 px-4 py-3 sm:px-6" role="status">
						<p className="text-sm font-medium text-foreground">
							Adding {adding.index + 1} of {adding.total}…
						</p>
						<div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary/30">
							<div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round(adding.progress * 100)}%` }} />
						</div>
					</div>
				) : null}
				<div className="flex flex-col gap-1 border-t border-border/60 px-4 py-3 text-sm sm:px-6">
					<p className={cn("font-medium", storage.level === "ok" ? "text-muted-foreground" : storage.level === "warn" ? "text-warning" : "text-destructive")}>
						{storage.text}
						{storage.level === "warn" ? ". Remove photos you no longer need before adding many more." : null}
						{full ? ". Remove photos you no longer need to add more." : null}
					</p>
					<p className="text-muted-foreground">Everything added here is public: anyone with its link can see it.</p>
				</div>
			</div>
			{framing ? <PhotoFraming key={framing.id} sessionId={sessionId} item={framing} onClose={() => setFraming(null)} /> : null}
		</DocumentSection>
	);
}

function MediaRow({
	item,
	index,
	count,
	cancelled,
	onDrop,
	onMove,
	onFrame,
}: {
	item: MediaItem;
	index: number;
	count: number;
	cancelled: boolean;
	onDrop: () => void;
	onMove: (by: -1 | 1) => void;
	onFrame: () => void;
}) {
	const controls = useDragControls();
	const router = useRouter();
	const confirm = useConfirm();
	const label = index === 0 ? "Cover" : `Photo ${index + 1}`;

	const remove = async () => {
		const ok = await confirm({
			title: "Remove this photo?",
			description: index === 0 && count > 1 ? "It leaves the website too, and the next photo becomes the cover." : "It leaves the website too. This can't be undone.",
			confirmLabel: "Remove",
			destructive: true,
		});
		if (!ok) return;
		const result = await removeMediaAction(item.id);
		if (result.error) return void notifyActionError(result, "Couldn't remove the photo");
		notify.success("Photo removed");
		notifyWebsite(result.website);
		router.refresh();
	};

	return (
		<Reorder.Item
			as="li"
			value={item}
			dragListener={false}
			dragControls={controls}
			onDragEnd={onDrop}
			className="relative flex items-center gap-3 bg-card px-2 py-3 first:rounded-t-3xl last:rounded-b-3xl sm:gap-4 sm:px-4"
		>
			{cancelled ? null : (
				<button
					type="button"
					aria-label={`Drag to move ${label.toLowerCase()}`}
					onPointerDown={(event) => controls.start(event)}
					className="flex h-11 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary/30 hover:text-foreground active:cursor-grabbing"
				>
					<Grip />
				</button>
			)}
			{/* eslint-disable-next-line @next/next/no-img-element -- her own photo, from storage */}
			<img src={item.thumbUrl} alt="" width={72} height={72} draggable={false} className="size-16 shrink-0 rounded-xl bg-muted object-cover sm:size-18" />
			<div className="min-w-0 flex-1">
				<p className="flex items-center gap-2 font-medium text-foreground">
					{label}
					{index === 0 ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Website & Instagram</span> : null}
				</p>
				<p className="text-sm text-muted-foreground">
					{item.width} × {item.height} · {megabytes(item.bytes)}
				</p>
			</div>
			{cancelled ? null : (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<RowActionsTrigger label={`Actions for ${label.toLowerCase()}`} />
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem disabled={index === 0} onClick={() => onMove(-1)}>
							<ArrowUp className="mr-2 size-4" />
							{index === 1 ? "Make it the cover" : "Move up"}
						</DropdownMenuItem>
						<DropdownMenuItem disabled={index === count - 1} onClick={() => onMove(1)}>
							<ArrowDown className="mr-2 size-4" />
							Move down
						</DropdownMenuItem>
						<DropdownMenuItem onClick={onFrame}>
							<Crop className="mr-2 size-4" />
							Frame for Instagram
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem className="text-destructive focus:text-destructive focus:[&_svg]:text-destructive" onClick={() => void remove()}>
							<Trash className="mr-2 size-4" />
							Remove
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</Reorder.Item>
	);
}

/** Six dots: the handle people know for "drag me". */
function Grip() {
	return (
		<svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden>
			{[3, 9, 15].flatMap((y) => [3, 9].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
		</svg>
	);
}
