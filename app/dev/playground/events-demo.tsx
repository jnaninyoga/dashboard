"use client";

import { EventForm } from "@/components/events/event-form";
import { EventMedia } from "@/components/events/event-media";
import { NotInCalendarNotice } from "@/components/events/not-in-calendar";
import { ParticipantWords } from "@/components/events/participant-words";
import { Reservations } from "@/components/events/reservations";
import { ShareKit } from "@/components/events/share-kit";
import { SessionRow } from "@/components/schedule/week-list";
import { eventFormValues } from "@/lib/domain/events/form";
import { type MediaItem } from "@/lib/domain/events/media";
import { places } from "@/lib/domain/events/rules";
import { type FeedSession } from "@/lib/domain/schedule/feed";
import type { WordsItem } from "@/lib/events/store";
import { type BookingRequest } from "@/services/database/schema";

// A limited event: three reservations (one from the website for two people,
// one added by hand and paid, one new that came in when it was full).
const base = { kind: "event", choiceKey: "lever", choiceLabel: "Lever de soleil", message: null, lang: "fr", statusChangedAt: null, clientId: null, ipHash: null, erasedAt: null, sessionId: "s", createdAt: new Date() };
const reservations = [
	{ ...base, id: "r1", ref: "WEB-1A2B3C4D", name: "Salma Bennani", phone: "06 61 28 64 64", status: "confirmed", partySize: 2, source: "website", paidAt: null, arrivedWhenFull: false },
	{ ...base, id: "r2", ref: null, name: "Tom Whitaker", phone: "+44 7700 900123", status: "confirmed", partySize: 1, source: "whatsapp", paidAt: new Date(), arrivedWhenFull: false },
	{ ...base, id: "r3", ref: "WEB-9Z8Y7X6W", name: "Yasmine A.", phone: "0661000000", status: "new", partySize: 1, source: "website", paidAt: null, arrivedWhenFull: true },
] as unknown as BookingRequest[];

// What two participants wrote: a poem in Arabic with its French translation, and a
// few French lines translated into English, credited by initials.
const words: WordsItem[] = [
	{ id: "w1", sessionId: "s", form: "poem", lang: "ar", body: "صباح هادئ\nماء ساكن\nشمس تطل على الجبال\nوطيور تغني", translationFr: "Un matin calme\nUne eau tranquille\nUn soleil qui se lève sur les montagnes\nEt des oiseaux qui chantent", translationEn: null, credit: null, photoUpdatedAt: null, createdAt: new Date("2026-11-30T10:00:00Z") },
	{ id: "w2", sessionId: "s", form: "words", lang: "fr", body: "Un matin au bord du lac, le souffle s’apaise et le corps se pose.", translationFr: null, translationEn: "A morning by the lake: the breath settles and the body rests.", credit: "S. B.", photoUpdatedAt: null, createdAt: new Date("2026-11-30T11:00:00Z") },
];

// Photos drawn here (a sky, a sun, a horizon), so the playground needs no storage: a landscape,
// a portrait and a square, the first being the cover.
const sky = (width: number, height: number, top: string, bottom: string) =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${width * 0.62}" cy="${height * 0.58}" r="${Math.min(width, height) * 0.12}" fill="#fff4d6"/><rect y="${height * 0.7}" width="100%" height="${height * 0.3}" fill="#6b4f3a" opacity="0.85"/></svg>`,
	)}`;
const photo = (id: string, position: number, width: number, height: number, top: string, bottom: string): MediaItem => ({
	id,
	kind: "photo",
	position,
	url: sky(width, height, top, bottom),
	thumbUrl: sky(width, height, top, bottom),
	socialUrl: sky(width, height, top, bottom),
	framing: 0.5,
	width,
	height,
	bytes: 900_000,
	durationMs: null,
	createdAt: new Date("2026-11-30T10:00:00Z"),
});
const media = [photo("m1", 0, 1600, 1067, "#f6b58a", "#f9e1c5"), photo("m2", 1, 1200, 1600, "#8fb8d8", "#f4dcc0"), photo("m3", 2, 1600, 1600, "#c9a0c8", "#f7d6b5")];
const shareSession = {
	title: "Yoga au lever du soleil à l'Agafay",
	titleEn: "Sunrise yoga in the Agafay desert",
	descriptionFr: "Deux heures de yoga doux face aux dunes de pierre de l'Agafay, au lever du soleil. Thé à la menthe offert après la séance. Tapis fournis.",
	descriptionEn: "Two hours of gentle yoga facing the Agafay's stone dunes at sunrise. Mint tea after the session. Mats provided.",
	startsAt: new Date("2026-06-27T07:00:00Z"),
	endsAt: new Date("2026-06-27T09:00:00Z"),
	placeName: "Désert d'Agafay",
	price: 350,
	capacity: 12,
	slug: "lever-agafay",
	listed: true,
};
const GB = 1024 ** 3;

// Rows of the Schedule: a session that happened, and two outdoor sessions
// deleted in Google Calendar itself (one on the website, one not).
const row = (over: Partial<FeedSession>): FeedSession => ({
	id: "g",
	title: "Yoga au lever du soleil à l'Agafay",
	type: "outdoor",
	start: "2026-11-28T08:00:00.000Z",
	end: "2026-11-28T10:00:00.000Z",
	day: "2026-11-28",
	startTime: "08:00",
	endTime: "10:00",
	status: "scheduled",
	external: false,
	checkIns: 0,
	refunded: 0,
	cancelReason: null,
	event: null,
	notInCalendar: false,
	onWebsite: false,
	...over,
});

export function EventsDemo() {
	return (
		<section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 rounded-3xl border bg-card p-6" data-testid="events-demo">
			<h2 className="text-xl">Events</h2>
			<div className="flex flex-col gap-3" data-testid="schedule-rows">
				<SessionRow session={row({ id: "a", title: "Yoga en plein air à la Palmeraie", startTime: "14:00", endTime: "15:00" })} ended />
				<SessionRow session={row({ id: "b", notInCalendar: true, onWebsite: true })} ended={false} />
				<SessionRow session={row({ id: "c", title: "Coucher de soleil au lac Lalla Takerkoust", startTime: "16:00", endTime: "17:30", notInCalendar: true })} ended={false} />
			</div>
			<NotInCalendarNotice sessionId="s" phase="upcoming" />
			<Reservations sessionId="s" reservations={reservations} places={places(3, 3)} cancelled={false} />
			<div data-testid="participant-words">
				<ParticipantWords sessionId="s" googleEventId="g" words={words} cancelled={false} />
			</div>
			<div data-testid="participant-words-empty">
				<ParticipantWords sessionId="s" googleEventId="g" words={[]} cancelled={false} />
			</div>
			<div data-testid="event-media">
				<EventMedia sessionId="s" items={media} storageUsed={1.2 * GB} cancelled={false} />
			</div>
			<div data-testid="event-media-empty">
				<EventMedia sessionId="s" items={[]} storageUsed={340 * 1024 ** 2} cancelled={false} />
			</div>
			<div data-testid="event-media-warn">
				<EventMedia sessionId="s" items={media.slice(0, 1)} storageUsed={8.4 * GB} cancelled={false} />
			</div>
			<div data-testid="event-media-full">
				<EventMedia sessionId="s" items={media.slice(0, 2)} storageUsed={10 * GB} cancelled={false} />
			</div>
			<div data-testid="share-kit">
				<ShareKit session={shareSession} items={media} siteUrl="https://jnaninyoga.com" />
			</div>
			<div data-testid="share-kit-unlisted">
				<ShareKit session={{ ...shareSession, listed: false }} items={media} siteUrl="https://jnaninyoga.com" />
			</div>
			<div data-testid="share-kit-empty">
				<ShareKit session={shareSession} items={[]} siteUrl="https://jnaninyoga.com" />
			</div>
			<EventForm
				sessionId="s"
				cancelled={false}
				initial={eventFormValues({
					title: "Lever de soleil à la Palmeraie",
					startsAt: new Date("2026-11-22T07:00:00Z"),
					endsAt: new Date("2026-11-22T09:00:00Z"),
					price: "250.00",
					onWebsite: true,
					descriptionFr: "Une heure de pratique au lever du soleil.",
					titleEn: null,
					descriptionEn: null,
					placeName: "Palmeraie",
					placeMapsUrl: null,
					capacity: 3,
				} as never)}
			/>
		</section>
	);
}
