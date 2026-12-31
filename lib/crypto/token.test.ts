import { expect, test } from "vitest";

import { openToken, sealToken } from "./token";

const KEY = Buffer.alloc(32, 7).toString("base64");

test("round trip", () => expect(openToken(sealToken("EAAG-secret", KEY), KEY)).toBe("EAAG-secret"));

test("random IV: same input seals differently", () => expect(sealToken("x", KEY)).not.toBe(sealToken("x", KEY)));

test("sealed text never contains the token", () => expect(sealToken("EAAG-secret", KEY)).not.toContain("EAAG"));

test("tampered ciphertext is refused", () => {
	const [v, iv, tag, data] = sealToken("EAAG-secret", KEY).split(":");
	const flipped = data.slice(0, -2) + (data.at(-2) === "A" ? "B" : "A") + data.at(-1);
	expect(() => openToken([v, iv, tag, flipped].join(":"), KEY)).toThrow();
});

test("a shortened tag is refused", () => {
	const [v, iv, tag, data] = sealToken("EAAG-secret", KEY).split(":");
	expect(() => openToken([v, iv, tag.slice(0, 6), data].join(":"), KEY)).toThrow();
});

test("wrong key is refused", () =>
	expect(() => openToken(sealToken("x", KEY), Buffer.alloc(32, 8).toString("base64"))).toThrow());

test("missing or short key is refused", () => {
	expect(() => sealToken("x", Buffer.alloc(16).toString("base64"))).toThrow(/META_TOKEN_KEY/);
	expect(() => sealToken("x", "")).toThrow(/META_TOKEN_KEY/);
});

test("text that was never sealed is refused without being repeated", () => {
	expect(() => openToken("EAAG-secret", KEY)).toThrow(/META_TOKEN_KEY|sealed/);
	expect(() => openToken("EAAG-secret", KEY)).not.toThrow(/EAAG/);
});
