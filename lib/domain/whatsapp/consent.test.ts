import { describe, expect, it } from "vitest";

import { consentState, isStopWord } from "./consent";

const june = (day: number) => new Date(`2026-06-${String(day).padStart(2, "0")}T10:00:00Z`);

describe("consentState", () => {
	it("nobody asked", () => {
		expect(consentState(undefined)).toBe("not_asked");
		expect(consentState({ okAt: null, stopAt: null })).toBe("not_asked");
	});
	it("agreed", () => expect(consentState({ okAt: june(1), stopAt: null })).toBe("agreed"));
	it("a later stop wins", () => expect(consentState({ okAt: june(1), stopAt: june(2) })).toBe("stopped"));
	it("a stop at the same moment wins", () => expect(consentState({ okAt: june(1), stopAt: june(1) })).toBe("stopped"));
	it("agreeing again after a stop", () => expect(consentState({ okAt: june(3), stopAt: june(2) })).toBe("agreed"));
	it("stopped without ever agreeing", () => expect(consentState({ okAt: null, stopAt: june(2) })).toBe("stopped"));
});

describe("isStopWord", () => {
	it.each([" STOP! ", "stop", "Stop 🙏", "Arrêter", "arrêt", "Désabonner", "UNSUBSCRIBE", "توقف", "إيقاف", "ايقاف."])(
		"%j stops",
		(text) => expect(isStopWord(text)).toBe(true),
	);
	it.each(["stop the 5pm class?", "merci", "", "🙏", "on arrête quand ?"])("%j doesn't", (text) =>
		expect(isStopWord(text)).toBe(false),
	);
});
