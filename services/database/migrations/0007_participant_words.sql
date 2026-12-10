CREATE TYPE "public"."words_form" AS ENUM('words', 'poem');--> statement-breakpoint
CREATE TYPE "public"."words_lang" AS ENUM('fr', 'en', 'ar');--> statement-breakpoint
CREATE TABLE "participant_words" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"form" "words_form" DEFAULT 'words' NOT NULL,
	"lang" "words_lang" DEFAULT 'fr' NOT NULL,
	"body" text NOT NULL,
	"translation_fr" text,
	"translation_en" text,
	"credit" text,
	"photo_mime" text,
	"photo" "bytea",
	"photo_updated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "participant_words" ADD CONSTRAINT "participant_words_session_id_studio_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."studio_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "participant_words_session_idx" ON "participant_words" USING btree ("session_id","created_at");