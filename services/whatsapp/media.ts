// Handing a file to Meta. The number that sends it gets it once and answers
// with an id, good for 30 days and for every message; Meta's reviewers get
// their own copy, as the example of a new wording.

import { graph, GraphError } from "@/services/meta/graph";
import { type WaCredentials } from "@/services/whatsapp/templates";

type Deps = { fetch?: typeof fetch };
export type MediaFile = { bytes: Buffer; mime: string; name: string };

/** Up to 16 MB from the server to Meta. */
const UPLOAD_TIMEOUT_MS = 60_000;

export async function uploadMedia(creds: WaCredentials, file: MediaFile, deps: Deps = {}): Promise<{ mediaId: string }> {
	const form = new FormData();
	form.append("messaging_product", "whatsapp");
	form.append("type", file.mime);
	form.append("file", new File([new Uint8Array(file.bytes)], file.name, { type: file.mime }));
	const { id } = await graph<{ id?: string }>(`${creds.phoneNumberId}/media`, {
		token: creds.token,
		method: "POST",
		body: form,
		fetch: deps.fetch,
		timeoutMs: UPLOAD_TIMEOUT_MS,
	});
	if (!id) throw new GraphError("unavailable", "Meta gave no media id");
	return { mediaId: id };
}

/** The example a wording with an attachment is reviewed with. */
export async function uploadSample(token: string, file: MediaFile, deps: Deps = {}): Promise<{ handle: string }> {
	const appId = process.env.META_APP_ID;
	if (!appId) throw new Error("META_APP_ID is not set");
	const session = await graph<{ id?: string }>(`${appId}/uploads`, {
		token,
		method: "POST",
		query: { file_name: file.name, file_length: String(file.bytes.length), file_type: file.mime },
		fetch: deps.fetch,
	});
	if (!session.id) throw new GraphError("unavailable", "Meta opened no upload");
	const { h } = await graph<{ h?: string }>(session.id, {
		token,
		method: "POST",
		// This one call has its own way to carry the token.
		headers: { Authorization: `OAuth ${token}`, file_offset: "0" },
		body: new Uint8Array(file.bytes),
		fetch: deps.fetch,
		timeoutMs: UPLOAD_TIMEOUT_MS,
	});
	if (!h) throw new GraphError("unavailable", "Meta gave no handle");
	return { handle: h };
}
