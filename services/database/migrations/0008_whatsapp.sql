CREATE TYPE "public"."whatsapp_category" AS ENUM('marketing', 'utility', 'authentication');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_language" AS ENUM('fr', 'en', 'ar');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_message_status" AS ENUM('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'held_back');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_mode" AS ENUM('own_number', 'second_number');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_ok_how" AS ENUM('in_person', 'whatsapp', 'form');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_send_status" AS ENUM('waiting_approval', 'sending', 'sent', 'refused', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_template_status" AS ENUM('pending', 'approved', 'rejected', 'paused', 'disabled');--> statement-breakpoint
CREATE TABLE "client_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"client_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_connection" (
	"id" text PRIMARY KEY DEFAULT 'whatsapp' NOT NULL,
	"mode" "whatsapp_mode" NOT NULL,
	"waba_id" text NOT NULL,
	"phone_number_id" text NOT NULL,
	"display_phone" text NOT NULL,
	"display_name" text NOT NULL,
	"token" text NOT NULL,
	"reply_phone" text,
	"connected_by" text,
	"connected_at" timestamp DEFAULT now() NOT NULL,
	"checked_at" timestamp,
	"broken_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "whatsapp_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"send_id" uuid NOT NULL,
	"phone_key" text NOT NULL,
	"phone" text NOT NULL,
	"client_id" uuid,
	"client_ids" uuid[] NOT NULL,
	"fields" jsonb NOT NULL,
	"wamid" text,
	"status" "whatsapp_message_status" DEFAULT 'queued' NOT NULL,
	"error_code" integer,
	"error" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_messages_wamid_unique" UNIQUE("wamid"),
	CONSTRAINT "whatsapp_messages_send_phone_unique" UNIQUE("send_id","phone_key")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_phones" (
	"phone_key" text PRIMARY KEY NOT NULL,
	"ok_at" timestamp,
	"ok_how" "whatsapp_ok_how",
	"stop_at" timestamp,
	"auto_reply_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" "whatsapp_send_status" NOT NULL,
	"refused_reason" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "whatsapp_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"body" text NOT NULL,
	"language" "whatsapp_language" NOT NULL,
	"fingerprint" text NOT NULL,
	"meta_name" text NOT NULL,
	"meta_id" text,
	"category" "whatsapp_category",
	"status" "whatsapp_template_status" DEFAULT 'pending' NOT NULL,
	"rejected_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"decided_at" timestamp,
	CONSTRAINT "whatsapp_templates_fingerprint_unique" UNIQUE("fingerprint"),
	CONSTRAINT "whatsapp_templates_meta_name_unique" UNIQUE("meta_name"),
	CONSTRAINT "whatsapp_templates_meta_id_unique" UNIQUE("meta_id")
);
--> statement-breakpoint
ALTER TABLE "whatsapp_connection" ADD CONSTRAINT "whatsapp_connection_connected_by_users_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_send_id_whatsapp_sends_id_fk" FOREIGN KEY ("send_id") REFERENCES "public"."whatsapp_sends"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_sends" ADD CONSTRAINT "whatsapp_sends_template_id_whatsapp_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."whatsapp_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_sends" ADD CONSTRAINT "whatsapp_sends_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_messages_send_status_idx" ON "whatsapp_messages" USING btree ("send_id","status");--> statement-breakpoint
CREATE INDEX "whatsapp_sends_status_idx" ON "whatsapp_sends" USING btree ("status");