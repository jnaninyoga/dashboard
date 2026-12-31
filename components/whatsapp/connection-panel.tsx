"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useConfirm } from "@/components/feedback/confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { disconnectWhatsappAction, type WhatsappSettings } from "@/lib/actions/whatsapp/connection";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { cn } from "@/lib/utils/ui";

import { Warning2, Whatsapp } from "iconsax-reactjs";

import { ConnectButton } from "./connect-button";

/** The number her messages come from, and whether it still works. */
export function ConnectionPanel({ settings, className }: { settings: WhatsappSettings; className?: string }) {
	const confirm = useConfirm();
	const router = useRouter();
	const [busy, setBusy] = useState(false);

	const disconnect = async (own: boolean) => {
		const ok = await confirm({
			title: "Disconnect WhatsApp?",
			description: own
				? "The dashboard stops sending messages. To give your phone its broadcast lists back, also open WhatsApp Business: Settings → Account → Business Platform → Disconnect."
				: "The dashboard stops sending messages. The ones already sent stay in Messages.",
			confirmLabel: "Disconnect",
			destructive: true,
		});
		if (!ok) return;
		setBusy(true);
		const result = await disconnectWhatsappAction();
		setBusy(false);
		if (result.error) return notifyActionError(result, "Couldn't disconnect WhatsApp");
		notify.success("WhatsApp disconnected");
		router.refresh();
	};

	if (!settings.connected) {
		return (
			<Frame className={className} icon={<Whatsapp size={24} variant="Bulk" aria-hidden />}>
				<p className="font-medium text-foreground">Not connected yet</p>
				<p className="text-sm text-muted-foreground">
					Send messages to your clients from the dashboard, from your WhatsApp Business number.
					{settings.signup ? " Your chats stay in the app on your phone." : " It's being set up."}
				</p>
				{settings.signup ? (
					<>
						<ul className="list-disc space-y-1.5 py-2 pl-4 text-sm text-muted-foreground marker:text-primary/50">
							<li>Have your phone with you: Meta asks you to confirm in WhatsApp Business.</li>
							<li>While it&apos;s connected, the broadcast lists on your phone can be read but not used. You write to lists from here.</li>
							<li>Computers linked to your WhatsApp are signed out once. You can link them again, except WhatsApp for Windows.</li>
						</ul>
						<ConnectButton signup={settings.signup} label="Connect my number" />
					</>
				) : null}
			</Frame>
		);
	}

	const own = settings.mode === "own_number";
	return (
		<Frame
			className={className}
			tone={settings.lapsed ? "warning" : "ok"}
			icon={settings.lapsed ? <Warning2 size={24} variant="Bulk" aria-hidden /> : <Whatsapp size={24} variant="Bulk" aria-hidden />}
		>
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<p className="font-medium text-foreground">{settings.displayName || "WhatsApp"}</p>
				<Badge variant={settings.lapsed ? "warning" : "success"}>{settings.lapsed ? "Needs reconnecting" : "Connected"}</Badge>
			</div>
			<p className="text-sm text-muted-foreground tabular-nums">{settings.displayPhone}</p>

			{settings.lapsed ? (
				<p className="pt-2 text-sm text-foreground">
					WhatsApp needs reconnecting. No message goes out until it is; the ones waiting are kept.
				</p>
			) : (
				<ul className="space-y-1.5 pt-2 text-sm text-muted-foreground">
					{settings.limitPerDay ? (
						<li>Up to {settings.limitPerDay.toLocaleString("en")} people a day. WhatsApp raises it as you send.</li>
					) : null}
					<li>
						{own
							? "Clients' replies reach your phone as usual. Its broadcast lists are read-only while the dashboard is connected."
							: "Only for messages from the dashboard. Whoever writes back is told to write to your usual number."}
					</li>
				</ul>
			)}

			<div className="flex flex-wrap items-start gap-3 pt-3">
				{settings.lapsed && settings.signup ? <ConnectButton signup={settings.signup} label="Reconnect" /> : null}
				<Button variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={() => disconnect(own)}>
					Disconnect
				</Button>
			</div>
		</Frame>
	);
}

function Frame({
	icon,
	tone = "ok",
	className,
	children,
}: {
	icon: React.ReactNode;
	tone?: "ok" | "warning";
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<div className={cn("flex items-start gap-4 rounded-2xl border bg-card p-5", className)}>
			<span
				className={cn(
					"flex size-11 shrink-0 items-center justify-center rounded-2xl",
					tone === "warning" ? "bg-warning/15 text-warning" : "bg-primary/8 text-primary",
				)}
			>
				{icon}
			</span>
			<div className="min-w-0 flex-1 space-y-1">{children}</div>
		</div>
	);
}
