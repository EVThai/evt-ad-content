ALTER TABLE "emergency_broadcasts" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "starts_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "daily_start" text;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "daily_end" text;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "days_of_week" smallint DEFAULT 127 NOT NULL;--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "emergency_broadcasts" SET "starts_at" = "created_at", "updated_at" = "created_at";
