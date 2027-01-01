"use client";

import { HealthAlertList } from "@/components/clients/health-alert-list";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { type Client, type HealthLog } from "@/services/database/schema";

import { Danger } from "iconsax-reactjs";

/**
 * Before a client with health alerts joins the class: she reads them, then
 * checks them in (or doesn't).
 */
export function HealthGuardrailDialog({
	isOpen,
	clientData,
	onAcknowledge,
	onCancel,
	isPending,
}: {
	isOpen: boolean;
	clientData: (Client & { healthLogs?: HealthLog[] }) | null;
	onAcknowledge: () => void;
	onCancel: () => void;
	isPending: boolean;
}) {
	if (!clientData) return null;
	const alerts = (clientData.healthLogs || []).filter((log) => log.isAlert);
	const first = clientData.fullName.trim().split(/\s+/)[0];

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && !isPending && onCancel()}>
			<DialogContent className="rounded-3xl sm:max-w-md">
				<DialogHeader>
					<span className="mb-1 flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive max-sm:mx-auto">
						<Danger size={24} variant="Bulk" />
					</span>
					<DialogTitle className="font-heading text-xl">{first} has health alerts</DialogTitle>
					<DialogDescription>Read them before {first} joins the class.</DialogDescription>
				</DialogHeader>

				<HealthAlertList alerts={alerts} className="-mx-1 max-h-[50vh] overflow-y-auto px-1" />

				<DialogFooter className="gap-2">
					<Button variant="ghost" onClick={onCancel} disabled={isPending} className="h-11 rounded-xl">
						Not now
					</Button>
					<Button onClick={onAcknowledge} disabled={isPending} className="h-11 rounded-xl font-semibold">
						{isPending ? "Checking in…" : `Check ${first} in`}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
