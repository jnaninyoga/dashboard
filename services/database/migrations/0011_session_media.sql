CREATE TYPE "public"."media_kind" AS ENUM('photo', 'video');--> statement-breakpoint
CREATE TABLE "session_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" "media_kind" NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"thumb_key" text NOT NULL,
	"social_key" text,
	"framing" real DEFAULT 0.5 NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" bigint NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "session_media_key_unique" UNIQUE("key"),
	CONSTRAINT "session_media_social_key_unique" UNIQUE("social_key")
);
--> statement-breakpoint
ALTER TABLE "session_media" ADD CONSTRAINT "session_media_session_id_studio_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."studio_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_media_session_idx" ON "session_media" USING btree ("session_id","position");