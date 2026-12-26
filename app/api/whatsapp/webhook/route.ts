import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { handleWebhookEvents } from "@/lib/whatsapp/events";
import { parseWebhook, verifySignature } from "@/services/whatsapp/webhook";

/**
 * Meta's webhook for WhatsApp: delivery statuses, Stop, replies, wordings
 * reviewed. Anyone can call this address, so the signature decides.
 */

/** Long enough to write to every phone: without it the platform's default may cut a send short. */
export const maxDuration = 300;

/** Meta calls this once, when the address is entered in the app's settings. */
export function GET(request: Request) {
	const query = new URL(request.url).searchParams;
	const token = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
	if (!token || query.get("hub.mode") !== "subscribe" || query.get("hub.verify_token") !== token) {
		return new Response("Forbidden", { status: 403 });
	}
	return new Response(query.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
	const raw = await request.text();
	if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET ?? "")) {
		return new Response("Bad signature", { status: 401 });
	}
	try {
		await handleWebhookEvents(parseWebhook(JSON.parse(raw)));
	} catch (error) {
		// Anything but a 200 makes Meta send it again later.
		const ref = logServerError("Handling a WhatsApp webhook", withoutVisitorData(error));
		return Response.json({ error: "not saved", ref }, { status: 500 });
	}
	return new Response("ok");
}
