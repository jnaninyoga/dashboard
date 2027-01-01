import * as route from "@/app/serwist/[path]/route";

import { describe, expect, it } from "vitest";

// The live site answered 500 for this file for months: only GET was
// exported, so the build never wrote it, and no phone could be notified.
describe("the service worker's file", () => {
	it("is written by the build, not on each request", async () => {
		expect(route.dynamic).toBe("force-static");
		expect(route.dynamicParams).toBe(false);
		expect(await route.generateStaticParams()).toContainEqual({ path: "sw.js" });
	});

	it("shows notifications and stores no page", async () => {
		const response = await route.GET(new Request("http://localhost/serwist/sw.js"), { params: Promise.resolve({ path: "sw.js" }) });
		const script = await response.text();
		expect(script).toContain("showNotification");
		expect(script).not.toMatch(/caches\.open|\.put\(|"fetch"/);
	});
});
