import { type MessageStatus } from "@/lib/domain/whatsapp/delivery";
import { type SendTone } from "@/lib/domain/whatsapp/state";
import { cn } from "@/lib/utils/ui";

const TONE: Record<SendTone, { chip: string; dot: string }> = {
	active: { chip: "bg-primary/10 text-primary", dot: "bg-primary" },
	success: { chip: "bg-success/10 text-success", dot: "bg-success" },
	warning: { chip: "bg-warning/10 text-warning", dot: "bg-warning" },
	alert: { chip: "bg-destructive/10 text-destructive", dot: "bg-destructive" },
	muted: { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
};

/** Where a message, or one phone of it, stands. */
export function StatusChip({ label, tone, className }: { label: string; tone: SendTone; className?: string }) {
	return (
		<span className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium whitespace-nowrap", TONE[tone].chip, className)}>
			<span aria-hidden className={cn("size-1.5 rounded-full", TONE[tone].dot)} />
			{label}
		</span>
	);
}

/** One phone's status, in her words. */
export const PHONE_STATUS: Record<MessageStatus, { label: string; tone: SendTone }> = {
	queued: { label: "Waiting", tone: "muted" },
	sending: { label: "Sending", tone: "active" },
	sent: { label: "Sent", tone: "active" },
	delivered: { label: "Delivered", tone: "success" },
	read: { label: "Read", tone: "success" },
	failed: { label: "Didn't arrive", tone: "alert" },
	held_back: { label: "Held back", tone: "warning" },
};
