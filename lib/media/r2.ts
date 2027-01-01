// Event photos live on Cloudflare R2 (S3-compatible). The browser uploads straight to it with a URL
// signed here, so a photo never passes through a Vercel function (their bodies stop at 4.5 MB).
// Plain module: imported by server actions and routes, never a "use server" file itself.
import { AwsClient, AwsV4Signer } from "aws4fetch";

/** Storage isn't set up, or a developer's machine points at a bucket that isn't a development one. */
export class MediaNotConfigured extends Error {}

export type MediaStore = { bucket: string; endpoint: string; publicUrl: string; client: AwsClient };

const UPLOAD_SECONDS = 600;

export function mediaStore(env: Readonly<Record<string, string | undefined>> = process.env): MediaStore {
	const accountId = env.R2_ACCOUNT_ID;
	const accessKeyId = env.R2_ACCESS_KEY_ID;
	const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
	const bucket = env.R2_BUCKET;
	const publicUrl = env.MEDIA_PUBLIC_URL;
	if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
		throw new MediaNotConfigured("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and MEDIA_PUBLIC_URL must all be set.");
	}
	// Only the production deploy may write to the studio's real bucket.
	if (env.VERCEL_ENV !== "production" && !bucket.endsWith("-dev")) {
		throw new MediaNotConfigured(`Outside production the bucket's name must end in -dev (got ${bucket}).`);
	}
	const endpoint = (env.R2_ENDPOINT || `https://${accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, "");
	return {
		bucket,
		endpoint,
		publicUrl,
		client: new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 2 }),
	};
}

const objectUrl = (store: MediaStore, key: string) => `${store.endpoint}/${store.bucket}/${key}`;

const amzDate = (now: Date) => now.toISOString().replace(/[:-]|\.\d{3}/g, "");

/** A URL allowing one PUT of exactly this type and size to this key, for ten minutes. */
export async function signUpload(key: string, type: string, size: number, store = mediaStore(), now = new Date()): Promise<string> {
	const url = new URL(objectUrl(store, key));
	url.searchParams.set("X-Amz-Expires", String(UPLOAD_SECONDS));
	const signer = new AwsV4Signer({
		method: "PUT",
		url: url.toString(),
		headers: { "content-type": type, "content-length": String(size) },
		accessKeyId: store.client.accessKeyId,
		secretAccessKey: store.client.secretAccessKey,
		service: "s3",
		region: "auto",
		datetime: amzDate(now),
		signQuery: true,
		allHeaders: true,
	});
	return (await signer.sign()).url.toString();
}

/** What storage holds at this key, or null when nothing is there. */
export async function readObject(key: string, store = mediaStore()): Promise<{ size: number; type: string } | null> {
	const response = await store.client.fetch(objectUrl(store, key), { method: "HEAD" });
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`Storage answered ${response.status} reading an object.`);
	return { size: Number(response.headers.get("content-length") ?? 0), type: response.headers.get("content-type") ?? "" };
}

/** Deletes each object; one already gone counts as deleted. */
export async function deleteObjects(keys: string[], store = mediaStore()): Promise<void> {
	for (const key of keys) {
		const response = await store.client.fetch(objectUrl(store, key), { method: "DELETE" });
		if (!response.ok && response.status !== 404) throw new Error(`Storage answered ${response.status} deleting an object.`);
	}
}

/** The public address of an object. */
export function mediaUrl(key: string, base = process.env.MEDIA_PUBLIC_URL ?? ""): string {
	return `${base.replace(/\/+$/, "")}/${key}`;
}
