import { toStudioTime } from "@/lib/utils/time";

/** From nine in the evening until nine in the morning, nobody's phone should ring for an announcement. */
const EVENING = 21;
const MORNING = 9;
/** Within the hour, it still counts as sent when she chose to. */
const HER_CHOICE_MS = 60 * 60 * 1000;

/**
 * Whether a message that waited for WhatsApp's approval may go out by itself
 * now. Approval can take a day, and must not land in the middle of the night:
 * the morning pass sends it instead. When she presses a button, it always goes.
 */
export function maySendUnasked(writtenAt: Date, now: Date): boolean {
	const hour = toStudioTime(now).getHours();
	return (hour >= MORNING && hour < EVENING) || now.getTime() - writtenAt.getTime() <= HER_CHOICE_MS;
}
