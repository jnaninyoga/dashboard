import { type SentFile } from "@/lib/actions/whatsapp/messages";
import { type AttachmentKind, sizeLabel } from "@/lib/domain/whatsapp/attachment";

import { DocumentText, Gallery, Video, VideoPlay } from "iconsax-reactjs";

/** A file as the pages show it. `src` is its picture, or the video itself while she writes; null once neither is kept. */
export type ShownFile = { kind: AttachmentKind; name: string; size: number; src: string | null };

export const shownFile = (file: SentFile): ShownFile => ({ ...file, src: file.hasThumb ? `/api/whatsapp/files/${file.id}` : null });

export const KIND_LABEL: Record<AttachmentKind, string> = { image: "Photo", video: "Video", document: "PDF" };
export const KIND_ICON = { image: Gallery, video: Video, document: DocumentText };

/** The attachment in the bubble, above the text, the way a phone shows it. */
export function BubbleAttachment({ file }: { file: ShownFile }) {
	const { kind, name, size, src } = file;
	if (kind === "document") {
		return (
			<div className="m-1 flex items-center gap-3 rounded-lg bg-black/5 p-3 dark:bg-white/8">
				<DocumentText size={28} variant="Bulk" aria-hidden className="shrink-0 text-[#e5484d]" />
				<div className="min-w-0">
					<p className="truncate text-sm font-medium" dir="auto">
						{name}
					</p>
					<p className="text-sm text-[#667781] tabular-nums dark:text-[#8696a0]">PDF · {sizeLabel(size)}</p>
				</div>
			</div>
		);
	}
	const media = "max-h-80 min-h-40 w-full rounded-lg object-cover";
	return (
		<div className="relative m-1 grid min-h-40 w-[calc(100%-0.5rem)] place-items-center overflow-hidden rounded-lg bg-black/5 dark:bg-white/8">
			{src === null ? (
				<span className="flex items-center gap-2 px-3 text-sm text-[#667781] dark:text-[#8696a0]">
					{kind === "image" ? <Gallery size={24} variant="Bulk" aria-hidden /> : <Video size={24} variant="Bulk" aria-hidden />}
					{KIND_LABEL[kind]} · {sizeLabel(size)}
				</span>
			) : kind === "image" ? (
				// eslint-disable-next-line @next/next/no-img-element -- her own file, from this page or the dashboard
				<img src={src} alt="The photo sent with the message" className={media} />
			) : (
				<>
					<video src={src} muted playsInline preload="metadata" aria-label="The video sent with the message" className={media} />
					<VideoPlay size={52} variant="Bold" aria-hidden className="absolute text-white drop-shadow-md" />
				</>
			)}
		</div>
	);
}
