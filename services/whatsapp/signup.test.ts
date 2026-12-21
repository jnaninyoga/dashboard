import { GraphError } from "@/services/meta/graph";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { businessAppNumber, exchangeCode, startCoexistenceSync } from "./signup";

const creds = { wabaId: "waba", phoneNumberId: "phone", token: "tok" };

/** Answers each call with the next body, and keeps what was asked. */
function fakeMeta(...bodies: unknown[]) {
	const calls: { url: URL; method?: string; body: unknown; headers: Headers }[] = [];
	const fake: typeof fetch = async (address, init) => {
		calls.push({
			url: new URL(String(address)),
			method: init?.method,
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
			headers: new Headers(init?.headers),
		});
		return new Response(JSON.stringify(bodies[calls.length - 1] ?? {}));
	};
	return { fetch: fake, calls };
}

beforeEach(() => {
	vi.stubEnv("META_APP_ID", "app-1");
	vi.stubEnv("META_APP_SECRET", "sec");
});
afterEach(() => vi.unstubAllEnvs());

describe("exchangeCode", () => {
	it("trades the code for the token, as Meta documents it", async () => {
		const meta = fakeMeta({ access_token: "business-token", token_type: "bearer" });
		expect(await exchangeCode("the-code", { fetch: meta.fetch })).toEqual({ token: "business-token" });
		const [{ url, method, headers }] = meta.calls;
		expect(method).toBe("GET");
		expect(url.pathname).toMatch(/\/oauth\/access_token$/);
		expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: "app-1", client_secret: "sec", code: "the-code" });
		expect(headers.has("authorization")).toBe(false);
	});

	it("fails when Meta refuses the code, or answers without a token", async () => {
		const refused = fakeMeta({ error: { code: 100, error_subcode: 36008, message: "Error validating verification code" } });
		await expect(exchangeCode("old", { fetch: refused.fetch })).rejects.toMatchObject({ kind: "refused", subcode: 36008 });
		await expect(exchangeCode("odd", { fetch: fakeMeta({}).fetch })).rejects.toBeInstanceOf(GraphError);
	});

	it("says which setting is missing", async () => {
		vi.stubEnv("META_APP_ID", "");
		await expect(exchangeCode("x", { fetch: fakeMeta({}).fetch })).rejects.toThrow(/META_APP_ID/);
	});
});

describe("businessAppNumber", () => {
	const account = { wabaId: "waba", token: "tok" };
	const other = { id: "1", display_phone_number: "+212 6 00 00 00 01", verified_name: "Test", is_on_biz_app: false };
	const hers = { id: "2", display_phone_number: "+212 6 00 00 00 02", verified_name: "Jnanin Yoga", is_on_biz_app: true };

	it("picks the number that is on her phone's app", async () => {
		const meta = fakeMeta({ data: [other, hers] });
		expect(await businessAppNumber(account, { fetch: meta.fetch })).toEqual({
			id: "2",
			displayPhone: "+212 6 00 00 00 02",
			displayName: "Jnanin Yoga",
		});
		expect(meta.calls[0].url.pathname).toMatch(/\/waba\/phone_numbers$/);
		expect(meta.calls[0].url.searchParams.get("fields")).toContain("is_on_biz_app");
	});

	it("takes the only number when Meta doesn't say it's on the app yet", async () => {
		const { is_on_biz_app: _, ...unsaid } = hers;
		expect(await businessAppNumber(account, { fetch: fakeMeta({ data: [unsaid] }).fetch })).toMatchObject({ id: "2" });
	});

	it("never guesses: a number that isn't on the app, several unclear ones, or none", async () => {
		expect(await businessAppNumber(account, { fetch: fakeMeta({ data: [other] }).fetch })).toBeNull();
		const unclear = [{ id: "1" }, { id: "2" }];
		expect(await businessAppNumber(account, { fetch: fakeMeta({ data: unclear }).fetch })).toBeNull();
		expect(await businessAppNumber(account, { fetch: fakeMeta({}).fetch })).toBeNull();
	});
});

describe("startCoexistenceSync", () => {
	const kinds = (calls: { body: unknown }[]) => calls.map(({ body }) => (body as { sync_type: string }).sync_type);

	it("asks for the contacts, then the history", async () => {
		const meta = fakeMeta({ request_id: "a" }, { request_id: "b" });
		expect(await startCoexistenceSync(creds, { fetch: meta.fetch })).toEqual([]);
		expect(kinds(meta.calls)).toEqual(["smb_app_state_sync", "history"]);
		expect(meta.calls[0]).toMatchObject({ method: "POST", body: { messaging_product: "whatsapp" } });
		expect(meta.calls[0].url.pathname).toMatch(/\/phone\/smb_app_data$/);
	});

	it("goes on when Meta refuses one, because each runs only once", async () => {
		const meta = fakeMeta({ error: { code: 100, message: "Already requested" } }, { request_id: "b" });
		const refused = await startCoexistenceSync(creds, { fetch: meta.fetch });
		expect(kinds(meta.calls)).toEqual(["smb_app_state_sync", "history"]);
		expect(refused).toHaveLength(1);
		expect(refused[0]).toMatchObject({ kind: "refused" });
	});

	it("asks once more when Meta doesn't answer, then gives up", async () => {
		const silent = { error: { code: 2, message: "Service temporarily unavailable" } };
		const back = fakeMeta(silent, { request_id: "a" }, { request_id: "b" });
		expect(await startCoexistenceSync(creds, { fetch: back.fetch })).toEqual([]);
		expect(kinds(back.calls)).toEqual(["smb_app_state_sync", "smb_app_state_sync", "history"]);
		await expect(startCoexistenceSync(creds, { fetch: fakeMeta(silent, silent).fetch })).rejects.toMatchObject({
			kind: "unavailable",
		});
	});
});
