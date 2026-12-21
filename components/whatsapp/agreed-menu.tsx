"use client";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OK_HOW, type OkHow } from "@/lib/domain/whatsapp/consent";

import { ArrowDown2 } from "iconsax-reactjs";

/** "They agreed", then how: one tap more, and the agreement can be shown later. */
export function AgreedMenu({ label, disabled, onPick }: { label: string; disabled: boolean; onPick: (how: OkHow) => void }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button type="button" size="sm" className="h-10 rounded-xl" disabled={disabled}>
					{label}
					<ArrowDown2 size={16} aria-hidden />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start">
				{(Object.keys(OK_HOW) as OkHow[]).map((how) => (
					<DropdownMenuItem key={how} className="min-h-10" onSelect={() => onPick(how)}>
						{OK_HOW[how]}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
