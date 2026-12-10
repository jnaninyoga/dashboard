import { logServerError } from "@/lib/errors/server";
import { publicWordsPhoto } from "@/lib/events/store";

/** The photo with participants' words (a handwritten page), for the event's page on the website. Drafts have none here. */
export const dynamic = "force-dynamic";

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, ctx: { params: Promise<{ slug: string; wordsId: string }> }) {
	const { slug, wordsId } = await ctx.params;
	if (!/^[a-z0-9-]{1,80}$/.test(slug) || !/^[0-9a-f-]{36}$/.test(wordsId)) return notFound();
	try {
		const photo = await publicWordsPhoto(slug, wordsId);
		if (!photo) return notFound();
		// As for the event's photo: the exact version the site asks for (?v=) is cached for good, any other briefly.
		const current = new URL(request.url).searchParams.get("v") === String(photo.updatedAt.getTime());
		return new Response(new Uint8Array(photo.data), {
			headers: {
				"Content-Type": photo.mime,
				"Cache-Control": current ? "public, max-age=31536000, immutable" : "public, max-age=300, s-maxage=300",
				"X-Content-Type-Options": "nosniff",
				"Last-Modified": photo.updatedAt.toUTCString(),
			},
		});
	} catch (error) {
		logServerError("Serving the photo of participants' words", error);
		return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
	}
}
