ALTER TABLE "app_installs" ADD COLUMN "plate_number" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "chassis_number" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "out_of_service" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "service_changed_at" timestamp with time zone;