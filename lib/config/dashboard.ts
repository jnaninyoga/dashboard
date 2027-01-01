import {
	Buildings,
	Calendar,
	Card,
	DirectInbox,
	DiscountShape,
	DocumentText,
	Home2,
	type Icon,
	MenuBoard,
	Message,
	Notification,
	People,
	ReceiptText,
	Shop,
	TickCircle,
	Timer1,
	Whatsapp,
} from "iconsax-reactjs";

export type NavItem = {
	title: string;
	url: string;
	icon: Icon;
	/** Where the item counts as current, when wider than its own page. */
	match?: string;
	/** Flagged "New" until this day (YYYY-MM-DD), so she notices it; then it goes by itself. */
	newUntil?: string;
};

/** WhatsApp messages reached the dashboard on 2026-12-31. */
export const WHATSAPP_NEW_UNTIL = "2027-03-01";

/** Whether an item still wears its "New" flag. */
export const isNew = (item: { newUntil?: string }, now = new Date()) =>
	item.newUntil !== undefined && now < new Date(`${item.newUntil}T00:00:00Z`);

/**
 * The navigation, in the words of her day: what's happening today, the studio
 * itself, the billing of the hotels and companies she teaches for, and her
 * price list (what she sells, at what price). Settings are set up once and
 * visited rarely, so they fold away.
 */
export const dashboardConfig = {
	sections: [
		{
			label: "Today",
			items: [
				{ title: "Dashboard", url: "/", icon: Home2 },
				{ title: "Check-in", url: "/check-in", icon: TickCircle },
				// Bookings from the website, answered between classes.
				{ title: "Bookings", url: "/bookings", icon: DirectInbox },
			],
		},
		{
			label: "Studio",
			items: [
				{ title: "Schedule", url: "/schedule", icon: Calendar },
				{ title: "Clients", url: "/clients", icon: People },
				// WhatsApp to a list of clients.
				{ title: "Messages", url: "/messages", icon: Message, newUntil: WHATSAPP_NEW_UNTIL },
			],
		},
		{
			label: "Billing",
			items: [
				{ title: "Partners", url: "/b2b/partners", icon: Buildings },
				{ title: "Documents", url: "/b2b/documents", icon: DocumentText },
			],
		},
		{
			label: "Price list",
			items: [
				{ title: "Memberships", url: "/price-list/memberships", icon: Card },
				{ title: "Partner rates", url: "/price-list/partner-rates", icon: MenuBoard },
				{ title: "Discounts", url: "/price-list/discounts", icon: DiscountShape },
			],
		},
	] satisfies { label: string; items: NavItem[] }[],
	settings: [
		{ title: "Studio profile", url: "/settings/company", icon: Shop },
		{ title: "Studio hours", url: "/settings/schedule", icon: Timer1 },
		{ title: "Notifications", url: "/settings/notifications", icon: Notification },
		{ title: "WhatsApp", url: "/settings/whatsapp", icon: Whatsapp, newUntil: WHATSAPP_NEW_UNTIL },
	] satisfies NavItem[],
};

/**
 * The phone's bottom bar: her daily work, with "New" (+) in the middle. The
 * side menu holds the rest (Schedule, Partners, Settings).
 */
export const bottomBar = {
	start: [
		{ title: "Today", url: "/", icon: Home2 },
		{ title: "Check-in", url: "/check-in", icon: TickCircle },
	],
	end: [
		{ title: "Clients", url: "/clients", icon: People },
		// Quotes and invoices; current anywhere in billing, partners included.
		{ title: "Billing", url: "/b2b/documents", match: "/b2b", icon: ReceiptText },
	],
} satisfies Record<"start" | "end", NavItem[]>;

/** Remembers whether Settings is open; the layout reads it on the next visit. */
export const SETTINGS_COOKIE = "sidebar_settings";

/** The current page, or a page under it ("/clients/123" is under Clients). */
export const isCurrent = (pathname: string, url: string) =>
	url === "/" ? pathname === "/" : pathname === url || pathname.startsWith(`${url}/`);
