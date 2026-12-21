import { Fragment } from "react";

import { type Language, MESSAGE_COPY } from "@/lib/domain/whatsapp/copy";
import { toStyled } from "@/lib/domain/whatsapp/text";
import { cn } from "@/lib/utils/ui";

import { Back, ExportSquare } from "iconsax-reactjs";

import { BubbleAttachment, type ShownFile } from "./attachment-view";
import { MessageText } from "./message-text";

const TAG = { bold: "strong", italic: "em", strike: "s" } as const;

/** A text as WhatsApp shows it: *bold*, _italic_ and ~struck~, and any field left in it as a chip. */
export function StyledText({ text }: { text: string }) {
	return toStyled(text).map(({ text: part, style }, i) => {
		const Tag = style ? TAG[style] : Fragment;
		return (
			<Tag key={i}>
				<MessageText text={part} />
			</Tag>
		);
	});
}

/**
 * The message as it arrives on a phone: the attachment, her text, then what every message
 * carries, the way to stop and, from a second number, the way to write to her.
 */
export function MessageBubble({
	language,
	mode,
	attachment,
	className,
	children,
}: {
	language: Language;
	/** From her own number people simply answer, so there's no button to write to her. */
	mode: "own_number" | "second_number";
	attachment?: ShownFile | null;
	className?: string;
	children: React.ReactNode;
}) {
	const copy = MESSAGE_COPY[language];
	const dir = language === "ar" ? "rtl" : "ltr";
	return (
		<div className={cn("rounded-2xl bg-[#efeae2] p-4 dark:bg-[#0b141a]", className)}>
			<div dir={dir} lang={language} className="w-fit max-w-md min-w-56 overflow-hidden rounded-xl rounded-ss-none bg-white text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">
				{attachment ? <BubbleAttachment file={attachment} /> : null}
				<div className="space-y-1.5 px-3 py-2.5">
					<p className="leading-6 wrap-break-word whitespace-pre-line">{children}</p>
					<p className="text-sm text-[#667781] dark:text-[#8696a0]">{copy.footer}</p>
				</div>
				<div className="divide-y divide-black/8 border-t border-black/8 text-sm font-medium text-[#027eb5] dark:divide-white/10 dark:border-white/10 dark:text-[#53bdeb]">
					<p className="flex h-10 items-center justify-center gap-2">
						<Back size={16} aria-hidden />
						{copy.stop}
					</p>
					{mode === "second_number" ? (
						<p className="flex h-10 items-center justify-center gap-2">
							<ExportSquare size={16} aria-hidden />
							{copy.write}
						</p>
					) : null}
				</div>
			</div>
		</div>
	);
}
