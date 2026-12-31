import { useCallback, useEffect, useRef, useState } from "react";

import { type SentFile } from "@/lib/actions/whatsapp/messages";
import { ATTACHMENT_PROBLEM, type AttachmentKind, fileName, inspectFile, MAX_FILE_BYTES } from "@/lib/domain/whatsapp/attachment";
import { resizePhoto } from "@/lib/utils/photo";

import { type WhatsappApi } from "./api";
import { type ShownFile, shownFile } from "./attachment-view";

/** Sharp on any phone. The small one stays with the message for good. */
const PHOTO_SIDE = 2048;
const THUMB_SIDE = 800;
/** Enough of a file to know what it is, when it's too big to read whole. */
const HEAD_BYTES = 64;

type Prepared = { kind: AttachmentKind; name: string; blob: Blob; thumb: string | null };

const toBase64 = (blob: Blob) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});

/** What she picked, ready to send: a photo made lighter, a video or a PDF as it is. */
async function prepare(file: File): Promise<Prepared | { problem: string }> {
	if (file.type.startsWith("image/")) {
		try {
			const [photo, small] = await Promise.all([resizePhoto(file, PHOTO_SIDE, "jpeg"), resizePhoto(file, THUMB_SIDE, "jpeg")]);
			return { kind: "image", name: fileName(file.name, "image"), blob: photo.blob, thumb: await toBase64(small.blob) };
		} catch {
			return { problem: "This photo can't be read here. Try a JPEG or a PNG." };
		}
	}
	const readable = file.size > MAX_FILE_BYTES ? file.slice(0, HEAD_BYTES) : file;
	const found = inspectFile(new Uint8Array(await readable.arrayBuffer()), file.size);
	if ("problem" in found) return { problem: ATTACHMENT_PROBLEM[found.problem] };
	return { kind: found.kind, name: fileName(file.name, found.kind), blob: file, thumb: null };
}

export type Attached = ShownFile & {
	id: string;
	/** From 0 to 1 while it goes up. At 1 WhatsApp is still reading it. */
	progress: number;
	state: "uploading" | "ready" | "failed";
	problem?: string;
};

/**
 * The message's attachment: picked, sent up while she goes on writing, changed
 * or removed. `onKept` hears of the one the dashboard now has, or of none.
 */
export function useAttachment(upload: WhatsappApi["upload"], onKept: (file: SentFile | null) => void) {
	const [file, setFile] = useState<Attached | null>(null);
	/** Why the last file she picked can't go. The one before it stays. */
	const [problem, setProblem] = useState<string | null>(null);
	const [preparing, setPreparing] = useState(false);
	const running = useRef<AbortController | null>(null);
	const picked = useRef<Prepared | null>(null);
	const url = useRef<string | null>(null);

	/** Stops the upload under way and frees the picture shown for it. */
	const letGo = useCallback(() => {
		running.current?.abort();
		running.current = null;
		if (url.current) URL.revokeObjectURL(url.current);
		url.current = null;
	}, []);
	useEffect(() => letGo, [letGo]);

	const send = async (prepared: Prepared, shown: ShownFile) => {
		const abort = new AbortController();
		running.current = abort;
		// A new id each time: a part of an earlier file can never end up in this one.
		const id = crypto.randomUUID();
		const update = (change: Partial<Attached>) => {
			if (!abort.signal.aborted) setFile((now) => (now?.id === id ? { ...now, ...change } : now));
		};
		setFile({ ...shown, id, progress: 0, state: "uploading", problem: undefined });
		try {
			const result = await upload(id, prepared, { signal: abort.signal, onProgress: (progress) => update({ progress }) });
			if (abort.signal.aborted) return;
			update(result.error ? { state: "failed", problem: result.error } : { state: "ready", progress: 1 });
			if (!result.error) onKept({ id, kind: prepared.kind, name: prepared.name, size: prepared.blob.size, hasThumb: prepared.thumb !== null });
		} catch {
			update({ state: "failed", problem: "Couldn't upload the file. Try again." });
		}
	};

	const pick = async (chosen: File) => {
		setProblem(null);
		setPreparing(true);
		const prepared = await prepare(chosen).catch(() => ({ problem: "This file can't be read. Try another one." }));
		setPreparing(false);
		if ("problem" in prepared) return setProblem(prepared.problem);
		letGo();
		picked.current = prepared;
		if (prepared.kind !== "document") url.current = URL.createObjectURL(prepared.blob);
		await send(prepared, { kind: prepared.kind, name: prepared.name, size: prepared.blob.size, src: url.current });
	};

	return {
		file,
		problem,
		busy: preparing || file?.state === "uploading",
		pick,
		retry: () => {
			if (file && picked.current) void send(picked.current, file);
		},
		remove: () => {
			letGo();
			picked.current = null;
			setProblem(null);
			setFile(null);
			onKept(null);
		},
		/** An attachment the dashboard already has: an earlier message's, or the draft's. */
		start: (known: SentFile | null) => setFile(known && { ...shownFile(known), id: known.id, progress: 1, state: "ready" }),
	};
}
export type AttachmentControl = ReturnType<typeof useAttachment>;
