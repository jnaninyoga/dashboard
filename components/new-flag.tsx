import { cn } from "@/lib/utils/ui";

/** A quiet "New" beside something she hasn't had before (see `isNew`). */
export function NewFlag({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"shrink-0 rounded-full bg-accent px-1.5 text-[10px] leading-4 font-semibold tracking-wider text-accent-foreground uppercase",
				className,
			)}
		>
			New
		</span>
	);
}
