import { createHmac } from "node:crypto";

/** The one Graph API version every Meta call uses (WhatsApp, and Instagram and Facebook later). */
export const GRAPH_VERSION = "v27.0";

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * What a Meta refusal means for us:
 * - `lapsed`: the token no longer works, she has to reconnect;
 * - `permission`: the app isn't allowed to do this;
 * - `refused`: Meta won't take what we sent (a wording, a field);
 * - `limit`: too many calls just now;
 * - `blocked`: Meta restricted the account;
 * - `unavailable`: no usable answer, so whether it happened is unknown.
 */
export type GraphErrorKind = "lapsed" | "permission" | "refused" | "limit" | "blocked" | "unavailable" | "unknown";

export class GraphError extends Error {
	readonly kind: GraphErrorKind;
	readonly code?: number;
	readonly subcode?: number;

	constructor(kind: GraphErrorKind, message: string, detail: { code?: number; subcode?: number } = {}) {
		super(message);
		this.name = "GraphError";
		this.kind = kind;
		this.code = detail.code;
		this.subcode = detail.subcode;
	}
}

export type GraphOptions = {
	/** Null for the one call that asks for a token. */
	token: string | null;
	method?: "GET" | "POST" | "DELETE";
	query?: Record<string, string>;
	/** Sent as JSON, except a form or raw bytes, which go as they are. */
	body?: unknown;
	headers?: Record<string, string>;
	fetch?: typeof fetch;
	timeoutMs?: number;
	appSecret?: string;
};

const LIMIT = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);
const BLOCKED = new Set([368, 131031]);
const UNAVAILABLE = new Set([1, 2, 131000, 131016]);
const REFUSED = new Set([100, 131008, 131009]);

export function graphErrorKind(code?: number): GraphErrorKind {
	if (code === undefined) return "unknown";
	if (code === 190) return "lapsed";
	if (code === 10 || (code >= 200 && code <= 299)) return "permission";
	if (LIMIT.has(code)) return "limit";
	if (BLOCKED.has(code)) return "blocked";
	if (UNAVAILABLE.has(code)) return "unavailable";
	if (REFUSED.has(code) || (code >= 132000 && code <= 132999)) return "refused";
	return "unknown";
}

/** Proves to Meta that the call comes from our server, not from someone holding a stolen token. */
export function appSecretProof(token: string, appSecret: string): string {
	return createHmac("sha256", appSecret).update(token).digest("hex");
}

type MetaError = { code?: number; error_subcode?: number; message?: string };

/**
 * One call to Meta's Graph API. The token travels in a header, never in the
 * address, so it can't end up in a log of URLs. Throws a `GraphError`.
 */
export async function graph<T>(path: string, options: GraphOptions): Promise<T> {
	const { token, method = "GET", query = {}, body, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
	const appSecret = options.appSecret ?? process.env.META_APP_SECRET;
	if (!appSecret) throw new Error("META_APP_SECRET is not set");

	const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
	for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
	if (token !== null) url.searchParams.set("appsecret_proof", appSecretProof(token, appSecret));

	const asIs = body instanceof FormData || body instanceof Uint8Array;
	let response: Response;
	let answer: (T & { error?: MetaError }) | null;
	try {
		response = await (options.fetch ?? fetch)(url, {
			method,
			headers: {
				...(token === null ? {} : { Authorization: `Bearer ${token}` }),
				...(asIs || body === undefined ? {} : { "Content-Type": "application/json" }),
				...options.headers,
			},
			body: asIs ? (body as BodyInit) : body === undefined ? undefined : JSON.stringify(body),
			cache: "no-store",
			signal: AbortSignal.timeout(timeoutMs),
		});
		answer = (await response.json()) as T & { error?: MetaError };
	} catch {
		throw new GraphError("unavailable", "Meta didn't answer");
	}

	if (answer?.error) {
		const { code, error_subcode: subcode, message } = answer.error;
		throw new GraphError(graphErrorKind(code), message ?? "Meta refused the call", { code, subcode });
	}
	if (!response.ok || answer === null) {
		throw new GraphError("unavailable", `Meta answered ${response.status}`);
	}
	return answer;
}
