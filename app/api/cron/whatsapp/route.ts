import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { sweepSends } from "@/lib/whatsapp/send";

/**
 * Vercel's morning cron for WhatsApp messages: what an approval in the night
 * or an interrupted run left waiting goes out now. It has its own hour
 * because the website's pass runs at three, when phones should stay quiet.
 * Only Vercel knows the secret.
 */
export const dynamic = "force-dynamic";
/** Long enough to write to every phone: without it the platform's default may cut a send short. */
export const maxDuration = 300;

export async function GET(request: Request) {
	const secret = process.env.CRON_SECRET;
	if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
		return Response.json({ error: "unauthorized" }, { status: 401 });
	}
	try {
		return Response.json(await sweepSends());
	} catch (error) {
		const ref = logServerError("Resuming WhatsApp messages in the morning", withoutVisitorData(error));
		return Response.json({ error: "not done", ref }, { status: 500 });
	}
}
