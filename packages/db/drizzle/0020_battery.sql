ALTER TABLE "app_installs" ADD COLUMN "battery_pct" smallint;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "battery_charging" boolean;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "battery_at" timestamp with time zone;