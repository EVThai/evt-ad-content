ALTER TABLE "project_settings" ADD COLUMN "station_key_hash" text;--> statement-breakpoint
ALTER TABLE "project_settings" ADD COLUMN "station_key_issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_settings" ADD CONSTRAINT "project_settings_station_key_hash_unique" UNIQUE("station_key_hash");