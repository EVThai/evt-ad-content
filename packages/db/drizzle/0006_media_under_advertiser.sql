ALTER TABLE "advertisers" ADD COLUMN "project_code" text;--> statement-breakpoint
ALTER TABLE "advertisers" ADD COLUMN "is_evt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "advertiser_id" uuid;--> statement-breakpoint
ALTER TABLE "advertisers" ADD CONSTRAINT "advertisers_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_advertiser_id_advertisers_id_fk" FOREIGN KEY ("advertiser_id") REFERENCES "public"."advertisers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advertisers" ADD CONSTRAINT "advertisers_project_code_unique" UNIQUE("project_code");