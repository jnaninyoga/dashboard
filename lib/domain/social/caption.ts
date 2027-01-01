// The caption for an outdoor session's post, drafted from its own fields. It says the day, hours
// and price exactly as the website does, so a follower reads the same thing in both places.
import { STUDIO_TIME_ZONE } from "@/lib/utils/time";

type Lang = "fr" | "en";

export type CaptionSession = {
	title: string;
	titleEn: string | null;
	descriptionFr: string;
	descriptionEn: string | null;
	startsAt: Date;
	endsAt: Date;
	placeName: string;
	price: number;
	capacity: number | null;
	slug: string;
};

/** Until she sets her own (slice 2, Settings → Instagram & Facebook). */
export const DEFAULT_HASHTAGS = "#yoga #marrakech #yogamarrakech #jnaninyoga";

const day = (date: Date, lang: Lang) =>
	new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { timeZone: STUDIO_TIME_ZONE, weekday: "long", day: "numeric", month: "long" }).format(date);

const hour = (date: Date, lang: Lang) => {
	const parts = new Intl.DateTimeFormat("en-GB", { timeZone: STUDIO_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
	const h = Number(parts.find((p) => p.type === "hour")?.value);
	const m = parts.find((p) => p.type === "minute")?.value ?? "00";
	return lang === "fr" ? (m === "00" ? `${h}h` : `${h}h${m}`) : `${h}:${m}`;
};

const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: STUDIO_TIME_ZONE }).format(date);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Samedi 27 juin, 8h – 10h", or "Du samedi 27 juin, 8h, au dimanche 28 juin, 17h" (the website's `eventWhen`). */
export function eventWhen(startsAt: Date, endsAt: Date, lang: Lang): string {
	if (dayKey(startsAt) === dayKey(endsAt)) return `${capital(day(startsAt, lang))}, ${hour(startsAt, lang)} – ${hour(endsAt, lang)}`;
	return lang === "fr"
		? `Du ${day(startsAt, lang)}, ${hour(startsAt, lang)}, au ${day(endsAt, lang)}, ${hour(endsAt, lang)}`
		: `From ${day(startsAt, lang)}, ${hour(startsAt, lang)}, to ${day(endsAt, lang)}, ${hour(endsAt, lang)}`;
}

/** "350 Dh", with the website's spacing (non-breaking) and decimals. */
const price = (n: number, lang: Lang) => `${new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US").format(n).replace(/\u202f/g, "\u00a0")}\u00a0Dh`;

const WORDS = {
	fr: { perPerson: "par personne", free: "Gratuit", limited: "places limitées", booking: "Réservation :", bio: "lien en bio." },
	en: { perPerson: "per person", free: "Free", limited: "limited places", booking: "Booking:", bio: "link in bio." },
} as const;

const written = (text: string | null) => (text?.trim() ? text.trim() : null);

/** The caption she starts from: French, then English when an English title or description is written, then her hashtags. */
export function eventCaption(session: CaptionSession, options: { network: "instagram" | "facebook"; hashtags: string; siteUrl: string }): string {
	const site = options.siteUrl.replace(/\/+$/, "");
	const part = (lang: Lang, title: string, description: string | null, place: boolean, page: string) => {
		const w = WORDS[lang];
		const cost = session.price > 0 ? `${price(session.price, lang)} ${w.perPerson}` : w.free;
		const lines = [title, eventWhen(session.startsAt, session.endsAt, lang), ...(place ? [`📍 ${session.placeName.trim()}`] : []), session.capacity === null ? cost : `${cost} · ${w.limited}`];
		const booking = `${w.booking} ${options.network === "instagram" ? w.bio : page}`;
		return [lines.join("\n"), ...(description ? [description] : []), booking].join("\n\n");
	};
	const parts = [part("fr", session.title.trim(), session.descriptionFr.trim(), true, `${site}/evenements/${session.slug}/`)];
	const titleEn = written(session.titleEn);
	const descriptionEn = written(session.descriptionEn);
	if (titleEn || descriptionEn) parts.push("—", part("en", titleEn ?? session.title.trim(), descriptionEn, false, `${site}/en/events/${session.slug}/`));
	const hashtags = options.hashtags.trim();
	return [...parts, ...(hashtags ? [hashtags] : [])].join("\n\n");
}
