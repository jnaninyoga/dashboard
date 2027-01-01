import { sortAlerts } from "@/lib/domain/clients/card";
import { type HealthLog } from "@/lib/types";
import { cn } from "@/lib/utils/ui";

const AREA: Record<string, string> = { physical: "Body", mental: "Mind", lifestyle: "Lifestyle" };

/** A client's health alerts written out, critical first: before they join a class, and on their booking. */
export function HealthAlertList({ alerts, className }: { alerts: HealthLog[]; className?: string }) {
	return (
		<ul className={cn("grid gap-2", className)}>
			{sortAlerts(alerts).map((log) => (
				<li
					key={log.id}
					className={cn(
						"rounded-2xl border-l-4 px-4 py-3",
						log.severity === "critical" ? "border-l-destructive bg-destructive/5" : "border-l-warning bg-warning/5",
					)}
				>
					<p className="text-xs font-medium text-muted-foreground">
						{AREA[log.category] ?? "Health"}
						{log.severity === "critical" ? <span className="text-destructive">, critical</span> : null}
					</p>
					<p className="font-semibold text-foreground">{log.condition}</p>
					{log.treatment ? <p className="mt-0.5 text-sm text-muted-foreground">{log.treatment}</p> : null}
				</li>
			))}
		</ul>
	);
}
