ALTER TABLE "emergency_broadcasts" ADD COLUMN "media_r2_key" text;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "media_kind" "media_kind";--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "media_mime" text;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "media_bytes" bigint;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "media_sha256" text;