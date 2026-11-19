CREATE TYPE "public"."announcement_kind" AS ENUM('general', 'emergency_low', 'emergency_medium', 'emergency_high');--> statement-breakpoint
CREATE TABLE "announcement_styles" (
	"kind" "announcement_kind" PRIMARY KEY NOT NULL,
	"bg_color" text NOT NULL,
	"text_color" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "emergency_broadcasts" ADD COLUMN "kind" "announcement_kind" DEFAULT 'emergency_high' NOT NULL;--> statement-breakpoint
ALTER TABLE "announcement_styles" ADD CONSTRAINT "announcement_styles_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;