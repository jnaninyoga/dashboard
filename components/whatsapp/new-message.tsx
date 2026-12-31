"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";

import { MessageAdd } from "iconsax-reactjs";

import { NewMessageSheet } from "./new-message-sheet";

/**
 * The New message button and its sheet. The address holds whether it's open
 * (`?new=1`, with `to` a client or `from` an earlier message), so any page
 * can link to it and the phone's back button closes it.
 */
export function NewMessage() {
	const router = useRouter();
	const params = useSearchParams();
	const asked = params.get("new") === "1";

	// One frame late when the page opens with it, so the sheet knows by then
	// whether it's on a phone (from the bottom) or not (from the side).
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const frame = requestAnimationFrame(() => setReady(true));
		return () => cancelAnimationFrame(frame);
	}, []);

	// Each opening is a new message; a closing one keeps its own while it slides away.
	const [was, setWas] = useState(asked);
	const [opening, setOpening] = useState({ n: 0, to: params.get("to"), from: params.get("from") });
	if (asked !== was) {
		setWas(asked);
		if (asked) setOpening({ n: opening.n + 1, to: params.get("to"), from: params.get("from") });
	}

	return (
		<>
			<Button className="h-11 rounded-xl" onClick={() => window.history.pushState(null, "", "/messages?new=1")}>
				<MessageAdd size={20} aria-hidden />
				New message
			</Button>
			<NewMessageSheet
				key={opening.n}
				open={ready && asked}
				onOpenChange={(open) => {
					if (!open) window.history.replaceState(null, "", "/messages");
				}}
				onSent={(id) => router.replace(`/messages/${id}`)}
				to={opening.to ?? undefined}
				from={opening.from ?? undefined}
			/>
		</>
	);
}
