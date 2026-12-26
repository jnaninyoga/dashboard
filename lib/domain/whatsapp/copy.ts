/** The languages she can write a message in. */
export type Language = "fr" | "en" | "ar";

/** Their names in the Language picker, each as its readers write it. */
export const LANGUAGE_LABELS: Record<Language, string> = { fr: "Français", en: "English", ar: "العربية" };

type MessageCopy = {
	/** Under every message. */
	footer: string;
	/** The button that stops the messages. */
	stop: string;
	/** The button to Ouarda's own number, when messages come from a second one. */
	write: string;
	/** What the second number answers, since nobody reads it. */
	autoReply: (replyUrl: string) => string;
};

/**
 * What every message carries besides her text, in the message's language.
 * Changing a footer or a button makes a new wording, which Meta reviews again.
 */
export const MESSAGE_COPY: Record<Language, MessageCopy> = {
	fr: {
		footer: "Pour ne plus recevoir ces messages, touchez Stop.",
		stop: "Stop",
		write: "Écrire à Ouarda",
		autoReply: (url) => `Ce numéro envoie seulement les annonces du studio. Pour écrire à Ouarda : ${url}`,
	},
	en: {
		footer: "To stop these messages, tap Stop.",
		stop: "Stop",
		write: "Message Ouarda",
		autoReply: (url) => `This number only sends the studio's announcements. To write to Ouarda: ${url}`,
	},
	ar: {
		footer: "لإيقاف هذه الرسائل، اضغطي على إيقاف.",
		stop: "إيقاف",
		write: "راسلي وردة",
		autoReply: (url) => `هذا الرقم يرسل إعلانات الاستوديو فقط. لمراسلة وردة: ${url}`,
	},
};
