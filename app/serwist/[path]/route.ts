import { createSerwistRoute } from "@serwist/turbopack";

// All five, not just GET: they make the build write the file. Without them
// Vercel bundles it on every request, can't, and answers 500, and then no
// phone gets a notification.
export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute({
	swSrc: "app/sw.ts",
	// Nothing is stored on the phone (see app/sw.ts), so nothing to list.
	globPatterns: [],
});
