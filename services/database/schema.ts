import { type StandardLegalLabel } from "@/lib/types/b2b";

import { relations, sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	bigint,
	boolean,
	check,
	customType,
	date,
	decimal,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const categoryEnum = pgEnum("category", ["adult", "child", "student"]);
export const genderEnum = pgEnum("gender", ["male", "female"]);
export const referralSourceEnum = pgEnum("referral_source", [
	"social_media",
	"website",
	"friend",
	"professional_network",
	"other",
]);
export const walletStatusEnum = pgEnum("wallet_status", [
	"active",
	"empty",
	"cancelled",
	"expired",
]);
export const slotTypeEnum = pgEnum("slot_type", [
	"group",
	"private",
	"outdoor",
	"b2b",
]);

export const sessionStatusEnum = pgEnum("session_status", ["scheduled", "cancelled"]);

export const healthCategoryEnum = pgEnum("health_category", [
	"physical", // (Body): Includes: Medical history, Surgery, Trauma, Medications, Current Pain
	"mental", // (Mind): Includes: Anxiety, Depression, Stress, Emotional Shock
	"lifestyle", // (Lifestyle): Includes: Sleep, Diet, Sports, Work posture
]);

export const healthSeverityEnum = pgEnum("health_severity", [
	"info",
	"warning",
	"critical",
]);

export const discountTypeEnum = pgEnum("discount_type", [
	"percentage",
	"fixed",
]);

export const b2bDocumentStatusEnum = pgEnum("b2b_document_status", [
	"draft",
	"sent",
	"accepted",
	"unpaid",
	"partially_paid",
	"paid",
	"cancelled",
]);

export const b2bDocumentTypeEnum = pgEnum("b2b_document_type", [
	"quote",
	"invoice",
	// An avoir: it takes back part or all of an issued invoice.
	"credit_note",
]);

// What a money row is: a payment received, a payment undone (the cheque
// bounced, or it was recorded by mistake), a credit note set against an
// invoice, or money given back to the partner. Nothing is ever deleted.
export const b2bPaymentKindEnum = pgEnum("b2b_payment_kind", [
	"payment",
	"reversal",
	"credit",
	"refund",
]);

// How money was paid: hotels mostly by transfer or cheque, clients by cash
// or card. Shared by partner payments and membership sales.
export const paymentMethodEnum = pgEnum("payment_method", [
	"transfer",
	"cheque",
	"cash",
	"card",
]);

// What a visitor asked for on the website: a card, one of the class times,
// "not sure yet, let's talk", an outdoor event, or a quote for a company,
// hotel or association (the website's companies page).
export const bookingRequestKindEnum = pgEnum("booking_request_kind", [
	"card",
	"class",
	"other",
	"event",
	"quote",
]);

// Where a reservation came from: the website's form, or one she adds by hand.
export const bookingSourceEnum = pgEnum("booking_source", ["website", "whatsapp", "phone", "in_person"]);

export const bookingRequestStatusEnum = pgEnum("booking_request_status", [
	"new",
	"confirmed",
	"declined",
]);

// The website's two languages: a visitor is answered in the one they used.
export const siteLangEnum = pgEnum("site_lang", ["fr", "en"]);
// Participants' words about an outdoor session: plain words, or a poem whose lines stay whole;
// and the language they are written in, the website's two and Arabic.
export const wordsFormEnum = pgEnum("words_form", ["words", "poem"]);
export const wordsLangEnum = pgEnum("words_lang", ["fr", "en", "ar"]);

// WhatsApp messages to clients (docs/specs/whatsapp-messages.md).
export const whatsappOkHowEnum = pgEnum("whatsapp_ok_how", ["in_person", "whatsapp", "form"]);
export const whatsappModeEnum = pgEnum("whatsapp_mode", ["own_number", "second_number"]);
export const whatsappLanguageEnum = pgEnum("whatsapp_language", ["fr", "en", "ar"]);
export const whatsappTemplateStatusEnum = pgEnum("whatsapp_template_status", [
	"pending",
	"approved",
	"rejected",
	"paused",
	"disabled",
]);
export const whatsappCategoryEnum = pgEnum("whatsapp_category", ["marketing", "utility", "authentication"]);
export const whatsappSendStatusEnum = pgEnum("whatsapp_send_status", [
	"waiting_approval",
	"sending",
	"sent",
	"refused",
	"cancelled",
]);
// "sending" marks a row one worker has claimed: a crash leaves it there, and
// it is never sent again on its own, so no phone gets a message twice.
export const whatsappFileKindEnum = pgEnum("whatsapp_file_kind", ["image", "video", "document"]);
export const whatsappMessageStatusEnum = pgEnum("whatsapp_message_status", [
	"queued",
	"sending",
	"sent",
	"delivered",
	"read",
	"failed",
	"held_back",
]);

export const clients = pgTable("clients", {
	id: uuid("id").defaultRandom().primaryKey(),
	googleContactResourceName: text("google_contact_resource_name"),
	fullName: text("full_name").notNull(),
	email: text("email"),
	phone: text("phone").notNull(),
	address: text("address"),
	birthDate: date("birth_date").notNull(),
	gender: genderEnum("gender").notNull(),
	profession: text("profession"),
	consultationReason: text("consultation_reason"),
	referralSource: referralSourceEnum("referral_source"),
	// category: categoryEnum("category").notNull().default("adult"), // Deprecated
	// The discount she gives this client on memberships (Senior −12.5%…).
	discountId: uuid("discount_id").references(() => discounts.id),
	// Structured dossier for the detailed questionnaire
	intakeData: jsonb("intake_data"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	photoUrl: text("photo_url"),
});
export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;

export const healthLogs = pgTable("health_logs", {
	id: uuid("id").defaultRandom().primaryKey(),
	clientId: uuid("client_id")
		.references(() => clients.id, { onDelete: "cascade" })
		.notNull(),
	category: healthCategoryEnum("category").notNull(),
	condition: text("condition").notNull(),
	treatment: text("treatment"),
	severity: healthSeverityEnum("severity").default("info").notNull(),
	isAlert: boolean("is_alert").default(false).notNull(),
	startDate: date("start_date").defaultNow().notNull(),
	endDate: date("end_date"), // Null = Permanent
});
export type HealthLog = typeof healthLogs.$inferSelect;
export type NewHealthLog = typeof healthLogs.$inferInsert;

// What she sells, in one price list: membership cards to clients, and
// services to partners (hotels).
export const productKindEnum = pgEnum("product_kind", [
	"membership",
	"partner_service",
]);

// What a partner service's price is for: one session (séance), whoever
// comes within the group size.
export const productUnitEnum = pgEnum("product_unit", ["session"]);

export const products = pgTable(
	"products",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		kind: productKindEnum("kind").notNull(),
		name: text("name").notNull(), // "Pass 10 séances", "Famille"
		price: decimal("price", { precision: 10, scale: 2 }).notNull(),
		// A membership: the credits on the card (one per visit), and the months
		// it lasts (empty: no end).
		credits: integer("credits"),
		durationMonths: integer("duration_months"),
		// A partner service: what its price is for, and the group it takes, in
		// people (pax): 3 to 5 for "Famille"; no maximum for "10+".
		unit: productUnitEnum("unit"),
		groupMin: integer("group_min"),
		groupMax: integer("group_max"),
		// A membership on the website (jnaninyoga.com): shown or not, its key in
		// the site's links and copy ("start-to-align"), its place in the row, and
		// whether it wears the Popular badge.
		siteKey: text("site_key").unique(),
		onSite: boolean("on_site").default(false).notNull(),
		sitePosition: integer("site_position").default(0).notNull(),
		popular: boolean("popular").default(false).notNull(),
		// The lines on its card on the site, French and (optional) English.
		// Null until she writes them: the site keeps the lines it had for its key.
		sitePointsFr: text("site_points_fr").array(),
		sitePointsEn: text("site_points_en").array(),
		isArchived: boolean("is_archived").default(false).notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [
		check("products_price_not_negative", sql`${t.price} >= 0`),
		check(
			"products_membership_has_credits",
			sql`${t.kind} <> 'membership' OR ${t.credits} IS NOT NULL`,
		),
		check(
			"products_group_in_order",
			sql`${t.groupMin} IS NULL OR ${t.groupMax} IS NULL OR ${t.groupMin} <= ${t.groupMax}`,
		),
	],
);
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

// Her discounts, given to a client and applied when they buy a membership.
export const discounts = pgTable("discounts", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(), // e.g., "Senior", "Student"
	discountType: discountTypeEnum("discount_type")
		.notNull()
		.default("percentage"),
	discountValue: decimal("discount_value", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	isArchived: boolean("is_archived").default(false).notNull(),
});
export type Discount = typeof discounts.$inferSelect;
export type NewDiscount = typeof discounts.$inferInsert;

export const appSettings = pgTable("app_settings", {
	key: text("key").primaryKey(), // e.g., 'discount_student'
	value: text("value").notNull(), // e.g., '20' (Percentage)
});

export const clientWallets = pgTable("client_wallets", {
	id: uuid("id").defaultRandom().primaryKey(),
	clientId: uuid("client_id")
		.references(() => clients.id, { onDelete: "cascade" })
		.notNull(),
	// The membership it was sold as.
	productId: uuid("product_id").references(() => products.id),
	physicalCardRef: text("physical_card_ref"),
	remainingCredits: integer("remaining_credits").notNull(),
	status: walletStatusEnum("status").notNull().default("active"),
	amountPaid: decimal("amount_paid", { precision: 10, scale: 2 }), // Actual amount paid after discount
	// The sale, as it was made (empty on cards sold before it was recorded):
	// her price then, the discount she gave, and how she was paid.
	listPrice: decimal("list_price", { precision: 10, scale: 2 }),
	discountName: text("discount_name"),
	discountType: discountTypeEnum("discount_type"),
	discountValue: decimal("discount_value", { precision: 10, scale: 2 }),
	paymentMethod: paymentMethodEnum("payment_method"),
	paymentReference: text("payment_reference"),
	// The last day it can be used (the sale day, the membership's months
	// later). Empty: no end (cards sold before expiry existed).
	expiresOn: date("expires_on"),
	activatedAt: timestamp("activated_at").defaultNow(),
	lastUsedAt: timestamp("last_used_at"),
	// A sale undone (sold by mistake, or the money given back): the card
	// stays on record, its credits no longer count.
	cancelledAt: timestamp("cancelled_at"),
	cancelReason: text("cancel_reason"),
});
export type ClientWallet = typeof clientWallets.$inferSelect;
export type NewClientWallet = typeof clientWallets.$inferInsert;

export const attendanceLedger = pgTable("attendance_ledger", {
	id: uuid("id").defaultRandom().primaryKey(),
	walletId: uuid("wallet_id")
		.references(() => clientWallets.id, { onDelete: "cascade" })
		.notNull(),
	googleEventId: text("google_event_id"),
	checkInTime: timestamp("check_in_time").defaultNow().notNull(),
	slotType: slotTypeEnum("slot_type").notNull(),
	note: text("note"),
	/** Set when the session was cancelled: kept in history, credit given back. */
	cancelledAt: timestamp("cancelled_at"),
});
export type AttendanceLedger = typeof attendanceLedger.$inferSelect;

/**
 * Every session the dashboard creates, kept after it's cancelled (Google
 * Calendar forgets a deleted event; her history shouldn't). Sessions made
 * before this table, or directly in Google Calendar, have no row until they
 * are cancelled here.
 */
export const studioSessions = pgTable(
	"studio_sessions",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		googleEventId: text("google_event_id").notNull(),
		title: text("title").notNull(),
		type: slotTypeEnum("type").notNull(),
		startsAt: timestamp("starts_at").notNull(),
		endsAt: timestamp("ends_at").notNull(),
		status: sessionStatusEnum("status").notNull().default("scheduled"),
		cancelledAt: timestamp("cancelled_at"),
		cancelReason: text("cancel_reason"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		// An outdoor session is also an event on the website. Its price (also
		// on the Google event), and what the site shows: the French title is
		// `title`; the English one, the descriptions, the place, an optional
		// limit on places. It shows once `onWebsite` and its French description
		// and place are written; `slug` is its address there, fixed once shown.
		price: decimal("price", { precision: 10, scale: 2 }),
		titleEn: text("title_en"),
		descriptionFr: text("description_fr"),
		descriptionEn: text("description_en"),
		placeName: text("place_name"),
		placeMapsUrl: text("place_maps_url"),
		capacity: integer("capacity"),
		onWebsite: boolean("on_website").default(false).notNull(),
		slug: text("slug").unique(),
		publishedAt: timestamp("published_at"),
	},
	(t) => [
		unique("studio_sessions_google_event_id_unique").on(t.googleEventId),
		check("studio_sessions_capacity_positive", sql`${t.capacity} IS NULL OR ${t.capacity} >= 1`),
		check("studio_sessions_price_not_negative", sql`${t.price} IS NULL OR ${t.price} >= 0`),
		// The Schedule and the week strip read sessions by time range.
		index("studio_sessions_starts_at_idx").on(t.startsAt),
	],
);
export type StudioSession = typeof studioSessions.$inferSelect;
export type NewStudioSession = typeof studioSessions.$inferInsert;
export type NewAttendanceLedger = typeof attendanceLedger.$inferInsert;

/**
 * A booking sent from the website. Saved before she is told about it, so a
 * failed email or notification never loses one. Never deleted: when someone
 * asks for their data to go, their name, phone, email and message are blanked
 * (`erasedAt`) and the request stays in her counts.
 */
export const bookingRequests = pgTable(
	"booking_requests",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		// The code the visitor sees ("WEB-1A2B3C4D"); reservations she adds by
		// hand (later) have none.
		ref: text("ref").unique(),
		kind: bookingRequestKindEnum("kind").notNull(),
		// What they picked, as the website names it ("start-to-align", "8h30"),
		// and as they read it ("Start To Align (1 500 Dh)").
		choiceKey: text("choice_key"),
		choiceLabel: text("choice_label").notNull(),
		name: text("name").notNull(),
		phone: text("phone").notNull(),
		// Optional; the companies page asks for it. Her email notification replies to it.
		email: text("email"),
		message: text("message"),
		lang: siteLangEnum("lang").notNull().default("fr"),
		status: bookingRequestStatusEnum("status").notNull().default("new"),
		statusChangedAt: timestamp("status_changed_at"),
		// The client it's from, when the phone matched one as it arrived.
		clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
		// A keyed hash of the sender's IP, only to slow down floods.
		ipHash: text("ip_hash"),
		erasedAt: timestamp("erased_at"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		// A reservation for an outdoor session (its event on the website): which
		// session, for how many people, where it came from, when she had the money.
		sessionId: uuid("session_id").references((): AnyPgColumn => studioSessions.id, { onDelete: "set null" }),
		partySize: integer("party_size").default(1).notNull(),
		source: bookingSourceEnum("source").default("website").notNull(),
		paidAt: timestamp("paid_at"),
		// The session was already full when it came in (from a page built earlier).
		arrivedWhenFull: boolean("arrived_when_full").default(false).notNull(),
	},
	(t) => [
		check("booking_requests_party_size_positive", sql`${t.partySize} >= 1`),
		index("booking_requests_session_idx").on(t.sessionId),
		// The Requests list and the count read new ones, newest first.
		index("booking_requests_status_created_idx").on(t.status, t.createdAt),
		index("booking_requests_ip_created_idx").on(t.ipHash, t.createdAt),
	],
);
export type BookingRequest = typeof bookingRequests.$inferSelect;
export type NewBookingRequest = typeof bookingRequests.$inferInsert;

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** An outdoor session's photo for the website, resized in her browser, served by the public API. */
export const sessionPhotos = pgTable("session_photos", {
	sessionId: uuid("session_id")
		.primaryKey()
		.references(() => studioSessions.id, { onDelete: "cascade" }),
	mime: text("mime").notNull(),
	data: bytea("data").notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const mediaKindEnum = pgEnum("media_kind", ["photo", "video"]);

/**
 * An outdoor session's photos and videos, in her order (slice 1: photos). The files live on R2
 * (`lib/media/r2.ts`) under `events/<session>/`; the first photo is the cover the website and
 * Instagram lead with. `bytes` counts all of an item's files, for the storage line.
 */
export const sessionMedia = pgTable(
	"session_media",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		sessionId: uuid("session_id")
			.notNull()
			.references(() => studioSessions.id, { onDelete: "cascade" }),
		kind: mediaKindEnum("kind").notNull(),
		position: integer("position").notNull(),
		key: text("key").notNull().unique(),
		thumbKey: text("thumb_key").notNull(),
		socialKey: text("social_key").unique(),
		framing: real("framing").notNull().default(0.5),
		width: integer("width").notNull(),
		height: integer("height").notNull(),
		bytes: bigint("bytes", { mode: "number" }).notNull(),
		durationMs: integer("duration_ms"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [index("session_media_session_idx").on(t.sessionId, t.position)],
);
export type SessionMedia = typeof sessionMedia.$inferSelect;

/**
 * What participants wrote about an outdoor session (a few lines, a poem, a page of a
 * notebook), shown on its event page on the website in the order she added them. The text
 * is kept as written, line breaks included, with a translation into each website language
 * it isn't written in, a credit (a name, initials, or none: "a participant") and an
 * optional photo (a handwritten page), resized in her browser like the session's photo.
 */
export const participantWords = pgTable(
	"participant_words",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		sessionId: uuid("session_id")
			.notNull()
			.references(() => studioSessions.id, { onDelete: "cascade" }),
		form: wordsFormEnum("form").notNull().default("words"),
		lang: wordsLangEnum("lang").notNull().default("fr"),
		body: text("body").notNull(),
		translationFr: text("translation_fr"),
		translationEn: text("translation_en"),
		credit: text("credit"),
		photoMime: text("photo_mime"),
		photo: bytea("photo"),
		photoUpdatedAt: timestamp("photo_updated_at"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(t) => [index("participant_words_session_idx").on(t.sessionId, t.createdAt)],
);
export type ParticipantWords = typeof participantWords.$inferSelect;

/** The phones (and browsers) she turned notifications on for. */
export const pushSubscriptions = pgTable("push_subscriptions", {
	id: uuid("id").defaultRandom().primaryKey(),
	userId: text("user_id")
		.notNull()
		.references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
	endpoint: text("endpoint").notNull().unique(),
	p256dh: text("p256dh").notNull(),
	auth: text("auth").notNull(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	// The last time a notification reached it.
	lastOkAt: timestamp("last_ok_at"),
});
export type PushSubscription = typeof pushSubscriptions.$inferSelect;

/**
 * Who agreed to WhatsApp messages. A phone agrees, not a client: a mother and
 * her children share one. No row means nobody asked yet.
 */
export const whatsappPhones = pgTable("whatsapp_phones", {
	// `phoneKey(phone)`, so every way of writing a number is the same phone.
	phoneKey: text("phone_key").primaryKey(),
	okAt: timestamp("ok_at"),
	okHow: whatsappOkHowEnum("ok_how"),
	// Overrides `okAt` until she records a new agreement.
	stopAt: timestamp("stop_at"),
	// The last automatic answer from the announcements number.
	autoReplyAt: timestamp("auto_reply_at"),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type WhatsappPhone = typeof whatsappPhones.$inferSelect;

/** The studio's one WhatsApp connection (the row's id is always "whatsapp"). */
export const whatsappConnection = pgTable("whatsapp_connection", {
	id: text("id").primaryKey().default("whatsapp"),
	mode: whatsappModeEnum("mode").notNull(),
	wabaId: text("waba_id").notNull(),
	phoneNumberId: text("phone_number_id").notNull(),
	displayPhone: text("display_phone").notNull(),
	displayName: text("display_name").notNull(),
	// Sealed with META_TOKEN_KEY (lib/crypto/token.ts), never plain.
	token: text("token").notNull(),
	// Her usual number, for the automatic answer of a second number.
	replyPhone: text("reply_phone"),
	connectedBy: text("connected_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
	connectedAt: timestamp("connected_at").defaultNow().notNull(),
	checkedAt: timestamp("checked_at"),
	brokenAt: timestamp("broken_at"),
});
export type WhatsappConnectionRow = typeof whatsappConnection.$inferSelect;

/**
 * An attachment she picked: complete, checked, and handed to Meta. Meta keeps
 * its copy for 30 days, and so do we (`whatsappFileParts`); the row stays, so
 * an old message still says what it carried.
 */
export const whatsappFiles = pgTable("whatsapp_files", {
	// Made in the browser, before the first part is sent.
	id: uuid("id").primaryKey(),
	kind: whatsappFileKindEnum("kind").notNull(),
	mime: text("mime").notNull(),
	name: text("name").notNull(),
	size: integer("size").notNull(),
	/** A photo made small, to show with the message once the photo itself is gone. */
	thumb: bytea("thumb"),
	mediaId: text("media_id").notNull(),
	/** Meta ties the id to the number it was uploaded for. */
	mediaPhoneId: text("media_phone_id").notNull(),
	mediaAt: timestamp("media_at").notNull(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type WhatsappFile = typeof whatsappFiles.$inferSelect;

/** The file's bytes, as they arrived: the parts come first, the file once they're all here. */
export const whatsappFileParts = pgTable(
	"whatsapp_file_parts",
	{
		fileId: uuid("file_id").notNull(),
		part: integer("part").notNull(),
		data: bytea("data").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.fileId, t.part] }), index("whatsapp_file_parts_created_idx").on(t.createdAt)],
);

/** Wordings Meta reviewed, reused when she sends the same text again. */
export const whatsappTemplates = pgTable("whatsapp_templates", {
	id: uuid("id").defaultRandom().primaryKey(),
	body: text("body").notNull(),
	language: whatsappLanguageEnum("language").notNull(),
	fingerprint: text("fingerprint").notNull().unique(),
	metaName: text("meta_name").notNull().unique(),
	metaId: text("meta_id").unique(),
	/** The kind of attachment above the text, and the file Meta reviews as its example. */
	header: whatsappFileKindEnum("header"),
	fileId: uuid("file_id").references(() => whatsappFiles.id, { onDelete: "set null" }),
	category: whatsappCategoryEnum("category"),
	status: whatsappTemplateStatusEnum("status").notNull().default("pending"),
	rejectedReason: text("rejected_reason"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	decidedAt: timestamp("decided_at"),
});
export type WhatsappTemplate = typeof whatsappTemplates.$inferSelect;

/** One message she sent to a list of clients. */
export const whatsappSends = pgTable(
	"whatsapp_sends",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		templateId: uuid("template_id")
			.notNull()
			.references(() => whatsappTemplates.id, { onDelete: "restrict" }),
		text: text("text").notNull(),
		fileId: uuid("file_id").references(() => whatsappFiles.id, { onDelete: "set null" }),
		status: whatsappSendStatusEnum("status").notNull(),
		refusedReason: text("refused_reason"),
		createdBy: text("created_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		sentAt: timestamp("sent_at"),
	},
	(t) => [index("whatsapp_sends_status_idx").on(t.status)],
);
export type WhatsappSend = typeof whatsappSends.$inferSelect;

/** One phone in a send. */
export const whatsappMessages = pgTable(
	"whatsapp_messages",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		sendId: uuid("send_id")
			.notNull()
			.references(() => whatsappSends.id, { onDelete: "cascade" }),
		phoneKey: text("phone_key").notNull(),
		phone: text("phone").notNull(),
		// Whose details fill it in.
		clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
		// Every picked client on that phone.
		clientIds: uuid("client_ids").array().notNull(),
		fields: jsonb("fields").$type<Record<string, string>>().notNull(),
		wamid: text("wamid").unique(),
		status: whatsappMessageStatusEnum("status").notNull().default("queued"),
		errorCode: integer("error_code"),
		error: text("error"),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(t) => [
		unique("whatsapp_messages_send_phone_unique").on(t.sendId, t.phoneKey),
		index("whatsapp_messages_send_status_idx").on(t.sendId, t.status),
	],
);
export type WhatsappMessage = typeof whatsappMessages.$inferSelect;

/** Lists of clients she saved to write to again. */
export const clientLists = pgTable("client_lists", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	clientIds: uuid("client_ids")
		.array()
		.notNull()
		.default(sql`'{}'::uuid[]`),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type ClientList = typeof clientLists.$inferSelect;

export const whatsappSendsRelations = relations(whatsappSends, ({ one, many }) => ({
	template: one(whatsappTemplates, {
		fields: [whatsappSends.templateId],
		references: [whatsappTemplates.id],
	}),
	messages: many(whatsappMessages),
}));

export const whatsappMessagesRelations = relations(whatsappMessages, ({ one }) => ({
	send: one(whatsappSends, {
		fields: [whatsappMessages.sendId],
		references: [whatsappSends.id],
	}),
}));

export const bookingRequestsRelations = relations(bookingRequests, ({ one }) => ({
	client: one(clients, {
		fields: [bookingRequests.clientId],
		references: [clients.id],
	}),
	session: one(studioSessions, {
		fields: [bookingRequests.sessionId],
		references: [studioSessions.id],
	}),
}));

export const studioSessionsRelations = relations(studioSessions, ({ many }) => ({
	reservations: many(bookingRequests),
}));

export const clientsRelations = relations(clients, ({ many, one }) => ({
	healthLogs: many(healthLogs),
	wallets: many(clientWallets),
	discount: one(discounts, {
		fields: [clients.discountId],
		references: [discounts.id],
	}),
}));

export const healthLogsRelations = relations(healthLogs, ({ one }) => ({
	client: one(clients, {
		fields: [healthLogs.clientId],
		references: [clients.id],
	}),
}));

export const clientWalletsRelations = relations(
	clientWallets,
	({ one, many }) => ({
		client: one(clients, {
			fields: [clientWallets.clientId],
			references: [clients.id],
		}),
		product: one(products, {
			fields: [clientWallets.productId],
			references: [products.id],
		}),
		ledgerEntries: many(attendanceLedger),
	}),
);

export const attendanceLedgerRelations = relations(
	attendanceLedger,
	({ one }) => ({
		wallet: one(clientWallets, {
			fields: [attendanceLedger.walletId],
			references: [clientWallets.id],
		}),
	}),
);

export const discountsRelations = relations(discounts, ({ many }) => ({
	clients: many(clients),
}));

export const productsRelations = relations(products, ({ many }) => ({
	wallets: many(clientWallets),
	documentLines: many(b2bDocumentLines),
}));


// Sign-in (Better Auth). `accounts` also holds the Google tokens the app uses
// for Calendar and Contacts. Generated by `auth generate`; keep the shape.
export const users = pgTable("users", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").default(false).notNull(),
	image: text("image"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => /* @__PURE__ */ new Date())
		.notNull(),
});

export const sessions = pgTable(
	"sessions",
	{
		id: text("id").primaryKey(),
		expiresAt: timestamp("expires_at").notNull(),
		token: text("token").notNull().unique(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
	},
	(table) => [index("sessions_userId_idx").on(table.userId)],
);

export const accounts = pgTable(
	"accounts",
	{
		id: text("id").primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: timestamp("access_token_expires_at"),
		refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
		scope: text("scope"),
		password: text("password"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("accounts_userId_idx").on(table.userId)],
);

export const verifications = pgTable(
	"verifications",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: timestamp("expires_at").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("verifications_identifier_idx").on(table.identifier)],
);

export const usersRelations = relations(users, ({ many }) => ({
	sessions: many(sessions),
	accounts: many(accounts),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
	user: one(users, {
		fields: [sessions.userId],
		references: [users.id],
	}),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
	user: one(users, {
		fields: [accounts.userId],
		references: [users.id],
	}),
}));

export const b2bPartners = pgTable("b2b_partners", {
	id: uuid("id").defaultRandom().primaryKey(),
	companyName: text("company_name").notNull(),
	address: text("address"),
	taxId: text("tax_id"), // 'ICE' in Morocco
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type B2BPartner = typeof b2bPartners.$inferSelect;
export type NewB2BPartner = typeof b2bPartners.$inferInsert;

export const b2bContacts = pgTable("b2b_contacts", {
	id: uuid("id").defaultRandom().primaryKey(),
	partnerId: uuid("partner_id")
		.references(() => b2bPartners.id, { onDelete: "cascade" })
		.notNull(),
	fullName: text("full_name").notNull(),
	role: text("role"), // e.g., 'Front Desk', 'Manager'
	email: text("email"),
	phone: text("phone"),
	isPrimary: boolean("is_primary").default(false).notNull(),
	googleContactResourceName: text("google_contact_resource_name"),
	googleEtag: text("google_etag"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type B2BContact = typeof b2bContacts.$inferSelect;
export type NewB2BContact = typeof b2bContacts.$inferInsert;

export const b2bDocuments = pgTable(
	"b2b_documents",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		partnerId: uuid("partner_id")
			.references(() => b2bPartners.id, { onDelete: "cascade" })
			.notNull(),
		contactId: uuid("contact_id").references(() => b2bContacts.id),
		type: b2bDocumentTypeEnum("type").notNull(),
		status: b2bDocumentStatusEnum("status").notNull().default("draft"),
		// A quotation is numbered when it's created; an invoice only when it's
		// issued, so invoice numbers run without gaps in the order they were
		// issued (a deleted draft takes no number with it).
		documentNumber: text("document_number"),
		issueDate: date("issue_date").notNull(),
		dueDate: date("due_date"),
		subtotal: decimal("subtotal", { precision: 10, scale: 2 })
			.notNull()
			.default("0"),
		taxRate: decimal("tax_rate", { precision: 10, scale: 2 })
			.notNull()
			.default("0"),
		totalAmount: decimal("total_amount", { precision: 10, scale: 2 })
			.notNull()
			.default("0"),
		notes: text("notes"),
		parentDocumentId: uuid("parent_document_id").references(
			(): AnyPgColumn => b2bDocuments.id,
		),
		archivedAt: timestamp("archived_at"),
		archivedReason: text("archived_reason"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(t) => [
		unique("b2b_documents_document_number_unique").on(t.documentNumber),
		index("b2b_documents_archived_at_idx")
			.on(t.archivedAt)
			.where(sql`${t.archivedAt} IS NULL`),
	],
);
export type B2BDocument = typeof b2bDocuments.$inferSelect;
export type NewB2BDocument = typeof b2bDocuments.$inferInsert;

// Race-safe sequential numbering. One row per (type, year).
// Updated with SELECT … FOR UPDATE inside the same transaction as the document insert.
export const b2bDocumentSequences = pgTable(
	"b2b_document_sequences",
	{
		type: b2bDocumentTypeEnum("type").notNull(),
		year: integer("year").notNull(),
		nextValue: integer("next_value").notNull().default(1),
	},
	(t) => [primaryKey({ columns: [t.type, t.year] })],
);

export const b2bDocumentLines = pgTable("b2b_document_lines", {
	id: uuid("id").defaultRandom().primaryKey(),
	documentId: uuid("document_id")
		.references(() => b2bDocuments.id, { onDelete: "cascade" })
		.notNull(),
	description: text("description").notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 2 })
		.notNull()
		.default("1"),
	unitPrice: decimal("unit_price", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	totalPrice: decimal("total_price", { precision: 10, scale: 2 })
		.notNull()
		.default("0"),
	sourceLineId: uuid("source_line_id").references(
		(): AnyPgColumn => b2bDocumentLines.id,
		{ onDelete: "restrict" },
	),
	// The service from her price list the line sells, and what its quantity
	// counts ("10 séances"). Empty on a line she wrote herself, and on lines
	// written before (an issued document prints as it was issued).
	productId: uuid("product_id").references(() => products.id),
	unit: productUnitEnum("unit"),
	// Where the line sits on the document (lines saved together share one
	// created_at, so that can't order them).
	position: integer("position").notNull().default(0),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type B2BDocumentLine = typeof b2bDocumentLines.$inferSelect;
export type NewB2BDocumentLine = typeof b2bDocumentLines.$inferInsert;

export const b2bPayments = pgTable(
	"b2b_payments",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		documentId: uuid("document_id")
			.references(() => b2bDocuments.id, { onDelete: "cascade" })
			.notNull(),
		amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
		paymentDate: timestamp("payment_date").defaultNow().notNull(),
		// Empty on payments recorded before it was asked.
		method: paymentMethodEnum("method"),
		// The cheque or transfer number, to match the bank statement.
		reference: text("reference"),
		kind: b2bPaymentKindEnum("kind").notNull().default("payment"),
		// One receipt (a cheque) can pay several invoices of a quotation:
		// its rows share this id, so undoing it undoes all of them.
		receiptId: uuid("receipt_id"),
		// A reversal names the payment it undoes; a payment is undone once.
		reversesPaymentId: uuid("reverses_payment_id")
			.references((): AnyPgColumn => b2bPayments.id)
			.unique(),
		// A credit's other document: the credit note on the invoice's row,
		// the invoice on the credit note's.
		counterpartId: uuid("counterpart_id").references((): AnyPgColumn => b2bDocuments.id),
		// Why a payment was undone, or what a credit or refund was for.
		reason: text("reason"),
		notes: text("notes"),
		// Idempotency key. Client sends a UUID per dialog open; unique index prevents
		// duplicate writes from double-submit. Nullable so backfilled rows are fine.
		requestId: uuid("request_id").unique(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(t) => [
		check("b2b_payments_amount_positive", sql`${t.amount} > 0`),
		index("b2b_payments_document_date_idx").on(
			t.documentId,
			t.paymentDate.desc().nullsFirst(),
		),
	],
);

export type B2BPayment = typeof b2bPayments.$inferSelect;
export type NewB2BPayment = typeof b2bPayments.$inferInsert;

// Relations
export const b2bPartnersRelations = relations(b2bPartners, ({ many }) => ({
	contacts: many(b2bContacts),
	documents: many(b2bDocuments),
}));

export const b2bContactsRelations = relations(b2bContacts, ({ one, many }) => ({
	partner: one(b2bPartners, {
		fields: [b2bContacts.partnerId],
		references: [b2bPartners.id],
	}),
	documents: many(b2bDocuments),
}));

export const b2bDocumentsRelations = relations(
	b2bDocuments,
	({ one, many }) => ({
		partner: one(b2bPartners, {
			fields: [b2bDocuments.partnerId],
			references: [b2bPartners.id],
		}),
		contact: one(b2bContacts, {
			fields: [b2bDocuments.contactId],
			references: [b2bContacts.id],
		}),
		parent: one(b2bDocuments, {
			fields: [b2bDocuments.parentDocumentId],
			references: [b2bDocuments.id],
			relationName: "document_parent",
		}),
		children: many(b2bDocuments, {
			relationName: "document_parent",
		}),
		lines: many(b2bDocumentLines),
		payments: many(b2bPayments),
	}),
);

export const b2bPaymentsRelations = relations(b2bPayments, ({ one }) => ({
	document: one(b2bDocuments, {
		fields: [b2bPayments.documentId],
		references: [b2bDocuments.id],
	}),
}));

export const b2bDocumentLinesRelations = relations(
	b2bDocumentLines,
	({ one }) => ({
		document: one(b2bDocuments, {
			fields: [b2bDocumentLines.documentId],
			references: [b2bDocuments.id],
		}),
		product: one(products, {
			fields: [b2bDocumentLines.productId],
			references: [products.id],
		}),
	}),
);

// --- Business Profile ---

export const businessProfiles = pgTable("business_profiles", {
	id: uuid("id").defaultRandom().primaryKey(),
	companyName: text("company_name").notNull(),
	email: text("email"),
	phone: text("phone"),
	address: text("address"),
	bankDetails: text("bank_details"), // Markdown string
	showBankDetails: boolean("show_bank_details").default(true).notNull(),
	legalDetails:
		jsonb("legal_details").$type<
			{ label: StandardLegalLabel; value: string }[]
		>(),
	logoBase64: text("logo_base64"),
	signatureBase64: text("signature_base64"),
	operator: text("operator"), // Name of the representative/operator
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
