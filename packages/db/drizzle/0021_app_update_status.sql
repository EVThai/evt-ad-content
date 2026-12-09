ALTER TABLE "app_installs" ADD COLUMN "app_version_code" integer;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "device_owner" boolean;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "update_ready_code" integer;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "update_error" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "update_reported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "app_update_at" timestamp with time zone;