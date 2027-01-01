import { logServerError } from "@/lib/errors/server";
import { publicCoverBySlug } from "@/lib/events/store";

/**
 * An event's cover, for its page and social card on the website. Its photos are on R2, so this sends
 * the browser to the first one. Drafts, and events without a photo, have none here.
 */
export const dynamic = "force-dynamic";

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
	const { slug } = await ctx.params;
	if (!/^[a-z0-9-]{1,80}$/.test(slug)) return notFound();
	try {
		const cover = await publicCoverBySlug(slug);
		if (!cover) return notFound();
		return new Response(null, { status: 302, headers: { Location: cover.url, "Cache-Control": "public, max-age=300, s-maxage=300" } });
	} catch (error) {
		logServerError("Serving an event photo", error);
		return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
	}
}
