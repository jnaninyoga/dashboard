// Meta's connection window (Embedded Signup), opened through Facebook's own
// script. It answers in two halves, in either order: a message saying which
// account she connected, and a code we trade for the token.

import { type SignupConfig } from "@/lib/actions/whatsapp/connection";
import { readSignupMessage } from "@/lib/domain/whatsapp/signup";

type FacebookSdk = {
	init: (options: { appId: string; version: string; xfbml: boolean; cookie: boolean }) => void;
	login: (answer: (response: { authResponse?: { code?: string } | null }) => void, options: Record<string, unknown>) => void;
};
declare global {
	interface Window {
		FB?: FacebookSdk;
	}
}

let loading: Promise<void> | null = null;

/** Loads Facebook's script once. Rejects when something on her side blocks it (an ad blocker, often). */
export function loadFacebook({ appId, version }: SignupConfig): Promise<void> {
	loading ??= new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = "https://connect.facebook.net/en_US/sdk.js";
		script.async = true;
		script.crossOrigin = "anonymous";
		script.onload = () => {
			if (!window.FB) return reject(new Error("Facebook's script is empty"));
			window.FB.init({ appId, version, xfbml: false, cookie: false });
			resolve();
		};
		script.onerror = () => reject(new Error("Facebook's script is blocked"));
		document.head.append(script);
	}).catch((error: unknown) => {
		loading = null;
		throw error;
	});
	return loading;
}

export type SignupOutcome =
	{ kind: "connected"; code: string; wabaId: string } | { kind: "failed"; message: string } | { kind: "closed" };

/** How long the second half may take once the first is here. */
const OTHER_HALF_MS = 10_000;

/** Opens the window. Call it straight from the tap, or the browser blocks it. */
export function openSignup({ configId }: SignupConfig): Promise<SignupOutcome> {
	return new Promise((resolve) => {
		let code: string | undefined;
		let wabaId: string | undefined;
		let refusal: string | undefined;

		const finish = (outcome: SignupOutcome) => {
			window.removeEventListener("message", listen);
			resolve(outcome);
		};
		const both = () => {
			if (code && wabaId) finish({ kind: "connected", code, wabaId });
		};
		const listen = (event: MessageEvent) => {
			const message = readSignupMessage(event.origin, event.data);
			if (message?.kind === "finished") wabaId = message.wabaId;
			// She can still correct it in the window, so this only counts once it's closed.
			if (message?.kind === "failed") refusal = message.message;
			both();
		};
		window.addEventListener("message", listen);

		window.FB?.login(
			(response) => {
				code = response.authResponse?.code;
				if (!code) return finish(refusal ? { kind: "failed", message: refusal } : { kind: "closed" });
				both();
				setTimeout(() => finish({ kind: "failed", message: "Meta didn't say which number you connected." }), OTHER_HALF_MS);
			},
			{
				config_id: configId,
				response_type: "code",
				override_default_response_type: true,
				// v5 offers to connect the WhatsApp Business app she already has.
				extras: { version: "v5" },
			},
		);
	});
}
