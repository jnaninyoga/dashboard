ALTER TYPE "public"."booking_request_kind" ADD VALUE 'quote';--> statement-breakpoint
ALTER TABLE "booking_requests" ADD COLUMN "email" text;