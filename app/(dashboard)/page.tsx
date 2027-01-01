import { CockpitClient } from "@/components/dashboard/cockpit/client";
import { Greeting } from "@/components/dashboard/greeting";
import { NewRequests } from "@/components/dashboard/new-requests";
import { OverdueInvoices } from "@/components/dashboard/overdue-invoices";
import { ReconnectWhatsapp } from "@/components/dashboard/reconnect-whatsapp";
import { Renewals } from "@/components/dashboard/renewals";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { getOverdueInvoices } from "@/lib/actions/b2b/documents";
import { getRenewalsDue } from "@/lib/actions/clients/renewals";
import { getRequests } from "@/lib/actions/requests/queries";
import { getSessionFeed } from "@/lib/actions/schedule/feed";
import { requireUser } from "@/lib/auth/require-user";
import { waitingLine } from "@/lib/domain/attention/waiting";
import { logServerError } from "@/lib/errors/server";
import { studioDateString, weekDays, weekStart } from "@/lib/utils/time";
import { getUserProfile } from "@/lib/utils/user";
import { whatsappNeedsReconnecting } from "@/lib/whatsapp/connection";

/** The new bookings shown in full; the rest are counted, a tap away. */
const NEWEST = 3;

export default async function Home() {
	const user = await requireUser();
	const firstName = getUserProfile(user).firstName;

	// One Google Calendar request feeds both today's agenda and the week.
	const now = new Date();
	const today = studioDateString(now);
	const days = weekDays(weekStart(today));
	const [week, renewals, waiting, overdue, reconnectWhatsapp] = await Promise.all([
		getSessionFeed(days[0], days[6]),
		getRenewalsDue(),
		getRequests({ status: "new" }),
		getOverdueInvoices(),
		whatsappNeedsReconnecting().catch((error) => {
			logServerError("Checking the WhatsApp connection for Home", error);
			return false;
		}),
	]);
	const sessions = week.data ?? [];
	const bookings = waiting.data ?? [];

	return (
		<div className="flex flex-1 flex-col gap-6">
			<header className="flex flex-col items-start justify-between space-y-2 sm:flex-row sm:items-center sm:space-y-0">
				<Greeting firstName={firstName} now={now.toISOString()} />
			</header>

			{/* What needs her, in the order of docs/specs/notifications.md: what's broken, who's waiting, today, money, cards. */}
			{reconnectWhatsapp ? <ReconnectWhatsapp /> : null}

			<NewRequests
				requests={bookings.slice(0, NEWEST)}
				count={bookings.length}
				waiting={waitingLine(bookings.map((booking) => booking.createdAt), now)}
				error={waiting.error}
			/>

			<CockpitClient sessions={sessions.filter((session) => session.day === today)} error={week.error ?? null} />

			<OverdueInvoices invoices={overdue.data ?? []} error={overdue.error} />

			<Renewals due={renewals.data ?? []} error={renewals.error} today={today} signature={firstName || "Jnanin Yoga"} />

			{week.error === undefined ? (
				<WeekStrip days={days} sessions={sessions} today={today} now={now.toISOString()} />
			) : null}
		</div>
	);
}
