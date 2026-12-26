import { addDays, studioDateString, toStudioTime } from "@/lib/utils/time";

/** From nine in the evening until nine in the morning, nobody's phone should ring for an announcement. */
const EVENING = 21;
const MORNING = 9;
/** Within the hour, it still counts as sent when she chose to. */
const HER_CHOICE_MS = 60 * 60 * 1000;

/** `now`: it may go. `morning`: phones are asleep. `ask`: too much time has passed for it to go without her. */
export type Unasked = "now" | "morning" | "ask";

/**
 * When a message that waited (for WhatsApp's approval, or because it stopped
 * halfway) may go out by itself. Approval can take a day, and must not land in
 * the middle of the night. After the day she wrote it and the next, "class is
 * cancelled tomorrow" is no longer true, so she decides. When she presses a
 * button, it always goes.
 */
export function whenUnasked(writtenAt: Date, now: Date): Unasked {
	if (now.getTime() - writtenAt.getTime() <= HER_CHOICE_MS) return "now";
	const hour = toStudioTime(now).getHours();
	const today = studioDateString(now);
	const goesOn = hour < EVENING ? today : addDays(today, 1);
	if (goesOn > addDays(studioDateString(writtenAt), 1)) return "ask";
	return hour >= MORNING && hour < EVENING ? "now" : "morning";
}
