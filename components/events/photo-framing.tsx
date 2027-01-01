"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { FormSheet } from "@/components/form-sheet";
import { Button } from "@/components/ui/button";
import { prepareMediaUploadAction, reframeMediaAction } from "@/lib/actions/event-media";
import { type MediaItem } from "@/lib/domain/events/media";
import { cropRect, INSTAGRAM_ASPECT } from "@/lib/domain/social/crop";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { makeSocialFromUrl, putFile } from "@/lib/media/browser";

import { Crop, Refresh } from "iconsax-reactjs";

/**
 * Where Instagram's 4:5 frame sits on a photo: she drags it across (or down) the photo, or uses
 * the slider. Saving makes the new 4:5 JPEG in her browser and uploads it.
 */
export function PhotoFraming({ sessionId, item, onClose }: { sessionId: string; item: MediaItem; onClose: () => void }) {
	const router = useRouter();
	const sliderId = useId();
	const stage = useRef<HTMLDivElement>(null);
	const drag = useRef<{ start: number; framing: number; room: number } | null>(null);
	const [open, setOpen] = useState(true);
	const [framing, setFraming] = useState(item.framing);
	const [pending, startTransition] = useTransition();

	const crop = cropRect(item.width, item.height, INSTAGRAM_ASPECT, framing);
	const wide = item.width / item.height > INSTAGRAM_ASPECT;
	const fixed = crop.width === item.width && crop.height === item.height;
	// The frame and the dimmed parts, as fractions of the photo.
	const frame = { left: crop.x / item.width, top: crop.y / item.height, width: crop.width / item.width, height: crop.height / item.height };

	const close = (next: boolean) => {
		setOpen(next);
		if (!next) setTimeout(onClose, 300);
	};

	const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
		if (fixed || !stage.current) return;
		const box = stage.current.getBoundingClientRect();
		const room = wide ? box.width * (1 - frame.width) : box.height * (1 - frame.height);
		drag.current = { start: wide ? event.clientX : event.clientY, framing, room };
		event.currentTarget.setPointerCapture(event.pointerId);
	};
	const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d || d.room <= 0) return;
		const moved = (wide ? event.clientX : event.clientY) - d.start;
		setFraming(Math.min(1, Math.max(0, d.framing + moved / d.room)));
	};
	const onPointerUp = () => {
		drag.current = null;
	};

	const save = () =>
		startTransition(async () => {
			let social: Blob;
			try {
				social = await makeSocialFromUrl(item.url, item.width, item.height, framing);
			} catch {
				return void notify.error("Couldn't redraw the photo", { description: "Check the connection, then try again." });
			}
			const prepared = await prepareMediaUploadAction(sessionId, [{ role: "social", type: "image/jpeg", size: social.size }]);
			if (prepared.error || !prepared.data) return void notifyActionError(prepared, "Couldn't save the frame");
			try {
				await putFile(prepared.data.uploads[0].url, social);
			} catch (error) {
				return void notify.error("Couldn't save the frame", { description: error instanceof Error ? error.message : undefined });
			}
			const result = await reframeMediaAction(item.id, { framing, id: prepared.data.id });
			if (result.error) return void notifyActionError(result, "Couldn't save the frame");
			notify.success("Frame saved");
			close(false);
			router.refresh();
		});

	return (
		<FormSheet
			open={open}
			onOpenChange={close}
			busy={pending}
			dirty={Math.abs(framing - item.framing) > 0.001}
			icon={<Crop size={26} variant="Bulk" />}
			title="Frame for Instagram"
			description={fixed ? "This photo is already 4:5: Instagram shows it whole." : `Instagram shows photos at 4:5. Drag the frame ${wide ? "across" : "up or down"} to keep what matters.`}
			footer={
				<Button type="button" onClick={save} disabled={pending || fixed} className="h-11 rounded-xl">
					{pending ? <Refresh className="mr-2 size-4 animate-spin" /> : null}
					Save the frame
				</Button>
			}
		>
			<div className="grid gap-5 py-2">
				<div
					ref={stage}
					className={`relative mx-auto w-full touch-none overflow-hidden rounded-2xl bg-muted select-none ${fixed ? "" : wide ? "cursor-ew-resize" : "cursor-ns-resize"}`}
					style={{ aspectRatio: `${item.width} / ${item.height}`, maxHeight: "60vh", maxWidth: `calc(60vh * ${item.width / item.height})` }}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={onPointerUp}
					onPointerCancel={onPointerUp}
				>
					{/* eslint-disable-next-line @next/next/no-img-element -- her own photo, from storage */}
					<img src={item.url} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
					<div
						aria-hidden
						className="absolute rounded-md shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] ring-2 ring-white"
						style={{ left: `${frame.left * 100}%`, top: `${frame.top * 100}%`, width: `${frame.width * 100}%`, height: `${frame.height * 100}%` }}
					>
						<span className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">4:5</span>
					</div>
				</div>
				{fixed ? null : (
					<div className="grid gap-2">
						<label htmlFor={sliderId} className="text-sm font-medium text-foreground">
							Position
						</label>
						<input
							id={sliderId}
							type="range"
							min={0}
							max={100}
							step={1}
							value={Math.round(framing * 100)}
							onChange={(event) => setFraming(Number(event.target.value) / 100)}
							aria-valuetext={wide ? `${Math.round(framing * 100)}% from the left` : `${Math.round(framing * 100)}% from the top`}
							className="h-11 w-full cursor-pointer accent-primary"
						/>
						<div className="flex justify-between text-xs text-muted-foreground">
							<span>{wide ? "Left" : "Top"}</span>
							<span>{wide ? "Right" : "Bottom"}</span>
						</div>
					</div>
				)}
			</div>
		</FormSheet>
	);
}
