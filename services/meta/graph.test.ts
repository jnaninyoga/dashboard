import { describe, expect, it, vi } from "vitest";

import { appSecretProof, graph, GRAPH_VERSION, GraphError, graphErrorKind } from "./graph";

const answer = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

describe("graph", () => {
	it("signs the call with the app secret and keeps the token out of the address", async () => {
		const fake = answer({ ok: true });
		await graph("123/messages", {
			token: "tok-1",
			method: "POST",
			body: { a: 1 },
			query: { fields: "id" },
			fetch: fake,
			appSecret: "sec",
		});
		const [address, init] = fake.mock.calls[0];
		const url = new URL(String(address));
		expect(`${url.origin}${url.pathname}`).toBe(`https://graph.facebook.com/${GRAPH_VERSION}/123/messages`);
		expect(url.searchParams.get("appsecret_proof")).toBe(appSecretProof("tok-1", "sec"));
		expect(url.searchParams.get("fields")).toBe("id");
		expect(String(address)).not.toContain("tok-1");
		const headers = new Headers(init?.headers);
		expect(headers.get("authorization")).toBe("Bearer tok-1");
		expect(headers.get("content-type")).toBe("application/json");
		expect(init?.body).toBe('{"a":1}');
	});

	it("turns Meta's error into a kind, without the token", async () => {
		const fake = answer({ error: { code: 190, error_subcode: 463, message: "Error validating access token" } }, 401);
		const error = await graph("me", { token: "tok-1", fetch: fake, appSecret: "sec" }).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(GraphError);
		expect(error).toMatchObject({ kind: "lapsed", code: 190, subcode: 463 });
		expect(String(error)).not.toContain("tok-1");
	});

	it("reads an error sent with a 200", async () => {
		await expect(
			graph("me", { token: "t", fetch: answer({ error: { code: 4, message: "Too many" } }), appSecret: "s" }),
		).rejects.toMatchObject({ kind: "limit" });
	});

	it("says unavailable when Meta doesn't answer in time", async () => {
		const never: typeof fetch = (_, init) =>
			new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
		await expect(graph("me", { token: "t", fetch: never, timeoutMs: 5, appSecret: "s" })).rejects.toMatchObject({
			kind: "unavailable",
		});
	});

	it("says unavailable when the answer isn't JSON (a gateway page)", async () => {
		const page: typeof fetch = async () => new Response("<html>502</html>", { status: 502 });
		await expect(graph("me", { token: "t", fetch: page, appSecret: "s" })).rejects.toMatchObject({ kind: "unavailable" });
	});

	it("refuses to call without the app secret", async () => {
		const fake = answer({});
		await expect(graph("me", { token: "t", fetch: fake, appSecret: "" })).rejects.toThrow(/META_APP_SECRET/);
		expect(fake).not.toHaveBeenCalled();
	});
});

describe("graphErrorKind", () => {
	it.each([
		[190, "lapsed"],
		[10, "permission"],
		[200, "permission"],
		[299, "permission"],
		[4, "limit"],
		[131056, "limit"],
		[368, "blocked"],
		[131031, "blocked"],
		[1, "unavailable"],
		[131016, "unavailable"],
		[100, "refused"],
		[132001, "refused"],
		[131009, "refused"],
		[999, "unknown"],
		[undefined, "unknown"],
	])("%s → %s", (code, kind) => expect(graphErrorKind(code)).toBe(kind));
});
