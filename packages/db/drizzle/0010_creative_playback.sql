ALTER TABLE "creatives" ADD COLUMN "display_ms" integer;--> statement-breakpoint
ALTER TABLE "creatives" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "creatives" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "creatives" ADD COLUMN "ends_at" timestamp with time zone;