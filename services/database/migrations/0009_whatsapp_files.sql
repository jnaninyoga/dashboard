CREATE TYPE "public"."whatsapp_file_kind" AS ENUM('image', 'video', 'document');--> statement-breakpoint
CREATE TABLE "whatsapp_file_parts" (
	"file_id" uuid NOT NULL,
	"part" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_file_parts_file_id_part_pk" PRIMARY KEY("file_id","part")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "whatsapp_file_kind" NOT NULL,
	"mime" text NOT NULL,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"thumb" "bytea",
	"media_id" text NOT NULL,
	"media_phone_id" text NOT NULL,
	"media_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "whatsapp_sends" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "header" "whatsapp_file_kind";--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "file_id" uuid;--> statement-breakpoint
CREATE INDEX "whatsapp_file_parts_created_idx" ON "whatsapp_file_parts" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "whatsapp_sends" ADD CONSTRAINT "whatsapp_sends_file_id_whatsapp_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."whatsapp_files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_file_id_whatsapp_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."whatsapp_files"("id") ON DELETE set null ON UPDATE no action;