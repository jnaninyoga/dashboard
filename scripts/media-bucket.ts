/**
 * Prepares the bucket event photos go to, from a terminal.
 *
 * - Locally (R2_ENDPOINT set, an S3-compatible container such as RustFS): creates the bucket and
 *   lets anyone read it, as R2's public domain does.
 * - Everywhere: lets the dashboard's origin (NEXT_PUBLIC_SITE_URL) upload to it and read it back
 *   (her browser redraws a stored photo when she moves its Instagram frame). No other origin can.
 *
 * It reads R2_* and NEXT_PUBLIC_SITE_URL from the environment, and refuses a bucket whose name
 * doesn't end in -dev unless VERCEL_ENV=production is set for the run.
 * Run: npx tsx --env-file=.env.local scripts/media-bucket.ts
 */
import { createHash } from "node:crypto";

import { mediaStore } from "@/lib/media/r2";

const store = mediaStore();
const origin = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
const bucketUrl = `${store.endpoint}/${store.bucket}`;
const local = Boolean(process.env.R2_ENDPOINT);

async function send(what: string, url: string, init: RequestInit) {
	const response = await store.client.fetch(url, init);
	if (!response.ok) throw new Error(`${what}: storage answered ${response.status} ${await response.text()}`);
	console.log(`✓ ${what}`);
}

function withMd5(body: string): RequestInit {
	return { method: "PUT", body, headers: { "content-md5": createHash("md5").update(body).digest("base64") } };
}

async function main() {
	console.log(`Bucket ${store.bucket} at ${store.endpoint}`);

	if (local) {
		const exists = (await store.client.fetch(bucketUrl, { method: "HEAD" })).ok;
		if (exists) console.log("✓ bucket already there");
		else await send("bucket created", bucketUrl, { method: "PUT" });

		const policy = JSON.stringify({
			Version: "2012-10-17",
			Statement: [{ Effect: "Allow", Principal: { AWS: ["*"] }, Action: ["s3:GetObject"], Resource: [`arn:aws:s3:::${store.bucket}/*`] }],
		});
		await send("anyone can read it", `${bucketUrl}?policy`, { method: "PUT", body: policy, headers: { "content-type": "application/json" } });
	}

	const cors = [
		"<CORSConfiguration><CORSRule>",
		`<AllowedOrigin>${origin}</AllowedOrigin>`,
		"<AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod>",
		"<AllowedHeader>content-type</AllowedHeader>",
		"<MaxAgeSeconds>3600</MaxAgeSeconds>",
		"</CORSRule></CORSConfiguration>",
	].join("");
	await send(`${origin} can upload and read`, `${bucketUrl}?cors`, withMd5(cors));
}

main().then(
	() => process.exit(0),
	(error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	},
);
