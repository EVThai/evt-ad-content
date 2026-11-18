ALTER TABLE "app_installs" ADD COLUMN "device_key_hash" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "assigned_project_code" text;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "assigned_route_id" integer;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "current_route_id" integer;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "ads_refresh_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_installs" ADD CONSTRAINT "app_installs_assigned_project_code_project_refs_project_code_fk" FOREIGN KEY ("assigned_project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_installs" ADD CONSTRAINT "app_installs_assigned_route_id_route_refs_route_id_fk" FOREIGN KEY ("assigned_route_id") REFERENCES "public"."route_refs"("route_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_installs" ADD CONSTRAINT "app_installs_device_key_hash_unique" UNIQUE("device_key_hash");