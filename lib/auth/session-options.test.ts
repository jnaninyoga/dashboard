import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { makeSignature } from "better-auth/crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SESSION_OPTIONS } from "./session-options";

const SECRET = "test-secret-only-for-this-file-32-chars-min";
const TOKEN_COOKIE = "better-auth.session_token";
const CACHE_COOKIE = "better-auth.session_data";

// The real options on an in-memory store, counting trips to the session table.
async function setUp() {
	const auth = betterAuth({
		baseURL: "http://localhost:3001",
		secret: SECRET,
		database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
		session: SESSION_OPTIONS,
	});
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{ email: "ouarda@example.com", name: "Ouarda", emailVerified: true },
		{ method: "admin" },
	);
	const session = await ctx.internalAdapter.createSession(user.id, false);
	const lookups = vi.spyOn(ctx.internalAdapter, "findSession");
	const signed = encodeURIComponent(`${session.token}.${await makeSignature(session.token, SECRET)}`);

	const check = async (extraCookie = "") => {
		const cookie = [`${TOKEN_COOKIE}=${signed}`, extraCookie].filter(Boolean).join("; ");
		const { headers, response } = await auth.api.getSession({ headers: new Headers({ cookie }), returnHeaders: true });
		const cache = headers.getSetCookie().find((c) => c.startsWith(`${CACHE_COOKIE}=`));
		return { user: response?.user ?? null, cache: cache?.split(";")[0] ?? "" };
	};
	return { check, lookups, ctx, session };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("session check", () => {
	it("looks her up in the database once, then trusts the signed cookie", async () => {
		const { check, lookups } = await setUp();

		const first = await check();
		expect(first.user?.email).toBe("ouarda@example.com");
		expect(first.cache).not.toBe("");
		expect(lookups).toHaveBeenCalledTimes(1);

		const second = await check(first.cache);
		expect(second.user?.email).toBe("ouarda@example.com");
		expect(lookups).toHaveBeenCalledTimes(1);
	});

	it("ignores a cookie that was tampered with, and asks the database", async () => {
		const { check, lookups } = await setUp();
		const { cache } = await check();
		const tampered = cache.slice(0, -4) + (cache.endsWith("AAAA") ? "BBBB" : "AAAA");

		const result = await check(tampered);
		expect(result.user?.email).toBe("ouarda@example.com");
		expect(lookups).toHaveBeenCalledTimes(2);
	});

	it("asks the database again after 5 minutes", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const { check, lookups } = await setUp();
		const { cache } = await check();

		vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
		await check(cache);
		expect(lookups).toHaveBeenCalledTimes(2);
	});

	it("stops letting a signed-out session in once the 5 minutes are up", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const { check, ctx, session } = await setUp();
		const { cache } = await check();
		await ctx.internalAdapter.deleteSession(session.token);

		vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
		expect((await check(cache)).user).toBeNull();
	});
});
