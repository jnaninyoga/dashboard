// How long website bookings have waited for her answer.

import { daysBetween, studioDateString } from "@/lib/utils/time";

/** "The oldest has been waiting 3 days.", or null while they're all from today. */
export function waitingLine(received: Date[], now: Date = new Date()): string | null {
	if (!received.length) return null;
	const oldest = received.map((at) => studioDateString(at)).sort()[0];
	const days = daysBetween(oldest, studioDateString(now));
	if (days < 1) return null;
	const since = days === 1 ? "since yesterday" : `${days} days`;
	return received.length === 1 ? `It's been waiting ${since}.` : `The oldest has been waiting ${since}.`;
}
