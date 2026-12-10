// Participants' words about an outdoor session, and what the website shows of them.
// Pure rules: the actions and the public API call these.

export const WORDS_FORMS = ["words", "poem"] as const;
export type WordsForm = (typeof WORDS_FORMS)[number];

export const WORDS_LANGS = ["fr", "en", "ar"] as const;
export type WordsLang = (typeof WORDS_LANGS)[number];

/** The website's languages: a text gets a translation into each one it isn't written in. */
export const SITE_LANGS = ["fr", "en"] as const;
export type SiteLang = (typeof SITE_LANGS)[number];

export const WORDS_MAX = 2000;
export const CREDIT_MAX = 60;
/** A poem's lines each stay whole on the website, so they have to fit a phone's width. */
export const POEM_LINE_MAX = 60;
export const POEM_LINES_MAX = 40;

export const LANG_NAMES: Record<WordsLang, string> = { fr: "French", en: "English", ar: "Arabic" };

/** The site languages a text written in `lang` needs a translation into (Arabic: both). */
export function translationsFor(lang: WordsLang): SiteLang[] {
	return SITE_LANGS.filter((l) => l !== lang);
}

/** Line breaks as one kind, no spaces around a line, no blank lines at either end. */
export function cleanText(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.split("\n")
		.map((line) => line.trim())
		.join("\n")
		.replace(/^\n+|\n+$/g, "");
}

export type WordsInput = {
	form: WordsForm;
	lang: WordsLang;
	body: string;
	translationFr: string;
	translationEn: string;
	credit: string;
};

/** What stops the words from being saved, in her words. Translations are optional: without one, the site shows the words alone. */
export function wordsProblems(w: WordsInput): string[] {
	const problems: string[] = [];
	const body = cleanText(w.body);
	if (!body) problems.push("Write the words");
	if (body.length > WORDS_MAX) problems.push(`Keep the words under ${WORDS_MAX} characters`);
	if (w.form === "poem" && body) {
		const lines = body.split("\n").filter((line) => line.trim());
		if (lines.length > POEM_LINES_MAX) problems.push(`A poem of ${POEM_LINES_MAX} lines at most`);
		if (lines.some((line) => line.trim().length > POEM_LINE_MAX)) problems.push(`Keep each line of the poem under ${POEM_LINE_MAX} characters, so it fits a phone`);
	}
	for (const lang of translationsFor(w.lang)) {
		const translation = lang === "fr" ? w.translationFr : w.translationEn;
		if (cleanText(translation).length > WORDS_MAX) problems.push(`Keep the ${LANG_NAMES[lang]} translation under ${WORDS_MAX} characters`);
	}
	if (w.credit.trim().length > CREDIT_MAX) problems.push(`Keep the name under ${CREDIT_MAX} characters`);
	return problems;
}

/** The words as saved: cleaned, and only the translations their language needs (an empty one is none). */
export function wordsRow(w: WordsInput) {
	const needs = translationsFor(w.lang);
	const translation = (lang: SiteLang, text: string) => (needs.includes(lang) ? cleanText(text) || null : null);
	return {
		form: w.form,
		lang: w.lang,
		body: cleanText(w.body),
		translationFr: translation("fr", w.translationFr),
		translationEn: translation("en", w.translationEn),
		credit: w.credit.trim() || null,
	};
}

/** Participants' words as the website gets them, in the order she added them. */
export type SiteWords = {
	id: string;
	form: WordsForm;
	lang: WordsLang;
	text: string;
	/** Into each site language it isn't written in, or null when she gave none. */
	translation: { fr: string | null; en: string | null };
	/** A name or initials; null: the site says "a participant". */
	by: string | null;
	photo: boolean;
	/** When the photo last changed (ms): part of its address, so a new photo is never served from an old cache. */
	photoVersion: number | null;
};

type WordsRow = {
	id: string;
	form: WordsForm;
	lang: WordsLang;
	body: string;
	translationFr: string | null;
	translationEn: string | null;
	credit: string | null;
	photoUpdatedAt: Date | null;
	createdAt: Date;
};

export function siteWords(rows: WordsRow[]): SiteWords[] {
	return [...rows]
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
		.filter((w) => cleanText(w.body))
		.map((w) => {
			const needs = translationsFor(w.lang);
			const translation = (lang: SiteLang, text: string | null) => (needs.includes(lang) ? cleanText(text ?? "") || null : null);
			return {
				id: w.id,
				form: w.form,
				lang: w.lang,
				text: cleanText(w.body),
				translation: { fr: translation("fr", w.translationFr), en: translation("en", w.translationEn) },
				by: w.credit?.trim() || null,
				photo: w.photoUpdatedAt !== null,
				photoVersion: w.photoUpdatedAt ? w.photoUpdatedAt.getTime() : null,
			};
		});
}

/** Google Translate from the words' language into a site language, with the text already in. */
export function translateUrl(text: string, from: WordsLang, to: SiteLang): string {
	return `https://translate.google.com/?sl=${from}&tl=${to}&op=translate&text=${encodeURIComponent(text)}`;
}
