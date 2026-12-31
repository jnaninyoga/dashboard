"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { completeSignupAction, type SignupConfig } from "@/lib/actions/whatsapp/connection";
import { notify, notifyActionError } from "@/lib/feedback/notify";

import { loadFacebook, openSignup } from "./signup-window";

type Step = "loading" | "blocked" | "ready" | "open" | "saving";

/** Opens Meta's window to connect the number on her phone, then finishes on our side. */
export function ConnectButton({ signup, label }: { signup: SignupConfig; label: string }) {
	const router = useRouter();
	const [step, setStep] = useState<Step>("loading");
	const [note, setNote] = useState<string | null>(null);
	const attempt = useRef(0);

	useEffect(() => {
		let gone = false;
		loadFacebook(signup).then(
			() => void (gone || setStep("ready")),
			() => void (gone || setStep("blocked")),
		);
		return () => {
			gone = true;
		};
	}, [signup]);

	const connect = async () => {
		// Pressed again while a window is open: only the last one counts.
		const mine = ++attempt.current;
		setNote(null);
		setStep("open");
		const outcome = await openSignup(signup);
		if (mine !== attempt.current) return;
		if (outcome.kind !== "connected") {
			setStep("ready");
			setNote(outcome.kind === "failed" ? outcome.message : "Not connected: Meta's window was closed before the end.");
			return;
		}
		setStep("saving");
		const { code, wabaId } = outcome;
		const result = await completeSignupAction({ code, wabaId }).catch(() => ({ error: "The dashboard didn't answer. Try again." }));
		setStep("ready");
		if ("error" in result && result.error) {
			setNote(result.error);
			return notifyActionError(result, "Couldn't connect WhatsApp");
		}
		notify.success("WhatsApp connected");
		router.refresh();
	};

	return (
		<div>
			<Button className="h-11 rounded-xl px-5" disabled={step === "loading" || step === "blocked" || step === "saving"} onClick={connect}>
				{step === "saving" ? "Connecting…" : label}
			</Button>
			<p className="mt-2 text-sm text-muted-foreground empty:mt-0" role="status">
				{step === "blocked"
					? "Facebook is blocked in this browser. Turn off the ad blocker for this page, then reload it."
					: step === "open"
						? "Continue in Meta's window. Don't see it? Press the button again."
						: step === "saving"
							? "Keep this page open, it takes up to a minute."
							: note}
			</p>
		</div>
	);
}
