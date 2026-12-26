import { describe, expect, it } from "vitest";

import { readSignupMessage } from "./signup";

const FACEBOOK = "https://www.facebook.com";
const say = (event: string, data: unknown = {}) => JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event, data });

describe("readSignupMessage", () => {
	it("reads the account of the number she connected", () => {
		// What Meta documents for a WhatsApp Business app number: the account only.
		expect(readSignupMessage(FACEBOOK, say("FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", { waba_id: "102290129340398" }))).toEqual({
			kind: "finished",
			wabaId: "102290129340398",
		});
		expect(readSignupMessage(FACEBOOK, say("FINISH", { waba_id: 123456, phone_number_id: "9" }))).toEqual({
			kind: "finished",
			wabaId: "123456",
		});
	});

	it("reads Meta's refusal and a window closed early", () => {
		expect(readSignupMessage(FACEBOOK, say("ERROR", { error_message: "This number is already used.", error_code: "1" }))).toEqual({
			kind: "failed",
			message: "This number is already used.",
		});
		// An older window reported its errors as a cancellation.
		expect(readSignupMessage(FACEBOOK, say("CANCEL", { error_message: "No." }))).toEqual({ kind: "failed", message: "No." });
		expect(readSignupMessage(FACEBOOK, say("CANCEL", { current_step: "PHONE_NUMBER_SETUP" }))).toEqual({ kind: "closed" });
	});

	it("listens to Facebook only", () => {
		const finish = say("FINISH", { waba_id: "123456" });
		for (const origin of ["https://evilfacebook.com", "https://facebook.com.evil.com", "http://www.facebook.com", "null", ""])
			expect(readSignupMessage(origin, finish)).toBeNull();
		expect(readSignupMessage("https://facebook.com", finish)).not.toBeNull();
	});

	it("ignores everything else the window says", () => {
		for (const data of ["cb=f1&domain=x", "{", say("FINISH", {}), say("SOMETHING_NEW"), JSON.stringify({ type: "other" }), null, 4])
			expect(readSignupMessage(FACEBOOK, data)).toBeNull();
	});
});
