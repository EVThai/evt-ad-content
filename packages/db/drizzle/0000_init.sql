CREATE TYPE "public"."approval_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."campaign_kind" AS ENUM('network_ad', 'project_pr', 'system');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('draft', 'review', 'approved', 'paused', 'ended', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."channel" AS ENUM('announcer_audio', 'announcer_screen', 'smart_sign');--> statement-breakpoint
CREATE TYPE "public"."device_type" AS ENUM('announcer', 'smart_sign');--> statement-breakpoint
CREATE TYPE "public"."media_kind" AS ENUM('video', 'image', 'audio');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('super_admin', 'sales', 'project_admin');--> statement-breakpoint
CREATE TABLE "advertisers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"detail" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_project_approvals" (
	"campaign_id" uuid NOT NULL,
	"project_code" text NOT NULL,
	"status" "approval_status" DEFAULT 'pending' NOT NULL,
	"note" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	CONSTRAINT "campaign_project_approvals_campaign_id_project_code_pk" PRIMARY KEY("campaign_id","project_code")
);
--> statement-breakpoint
CREATE TABLE "campaign_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"project_code" text NOT NULL,
	"route_id" integer,
	"stop_id" integer,
	"device_id" uuid
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "campaign_kind" NOT NULL,
	"name" text NOT NULL,
	"owner_project_code" text,
	"advertiser_id" uuid,
	"category_code" text,
	"status" "campaign_status" DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"daily_start" text,
	"daily_end" text,
	"days_of_week" smallint DEFAULT 127 NOT NULL,
	"max_plays_per_hour" integer,
	"geofence_radius_m" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"code" text PRIMARY KEY NOT NULL,
	"name_th" text NOT NULL,
	"name_en" text
);
--> statement-breakpoint
CREATE TABLE "creatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"channel" "channel" NOT NULL,
	"media_id" uuid,
	"text" text,
	"lang" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"type" "device_type" NOT NULL,
	"project_code" text NOT NULL,
	"stop_id" integer,
	"vehicle_ref" text,
	"key_hash" text NOT NULL,
	"fcm_token" text,
	"app_version" text,
	"last_manifest_etag" text,
	"last_seen_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_code_unique" UNIQUE("code"),
	CONSTRAINT "devices_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"r2_key" text NOT NULL,
	"kind" "media_kind" NOT NULL,
	"mime" text NOT NULL,
	"original_name" text NOT NULL,
	"bytes" bigint NOT NULL,
	"sha256" text,
	"duration_ms" integer,
	"width" integer,
	"height" integer,
	"gain_db" real,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_assets_r2_key_unique" UNIQUE("r2_key")
);
--> statement-breakpoint
CREATE TABLE "play_daily" (
	"day" date NOT NULL,
	"device_id" uuid NOT NULL,
	"creative_id" uuid NOT NULL,
	"plays" integer NOT NULL,
	"completed_plays" integer NOT NULL,
	"total_ms" bigint NOT NULL,
	CONSTRAINT "play_daily_day_device_id_creative_id_pk" PRIMARY KEY("day","device_id","creative_id")
);
--> statement-breakpoint
CREATE TABLE "play_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"device_id" uuid NOT NULL,
	"client_log_id" text NOT NULL,
	"creative_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"played_ms" integer NOT NULL,
	"completed" boolean NOT NULL,
	"near_stop_id" integer,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_category_blocks" (
	"project_code" text NOT NULL,
	"category_code" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_category_blocks_project_code_category_code_pk" PRIMARY KEY("project_code","category_code")
);
--> statement-breakpoint
CREATE TABLE "project_refs" (
	"project_code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_settings" (
	"project_code" text PRIMARY KEY NOT NULL,
	"require_ad_approval" boolean DEFAULT true NOT NULL,
	"pr_share_percent" smallint DEFAULT 30 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_refs" (
	"route_id" integer PRIMARY KEY NOT NULL,
	"project_code" text NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"active" boolean DEFAULT true NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_stop_refs" (
	"route_id" integer NOT NULL,
	"stop_id" integer NOT NULL,
	"sequence" integer NOT NULL,
	CONSTRAINT "route_stop_refs_route_id_sequence_pk" PRIMARY KEY("route_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stop_refs" (
	"stop_id" integer PRIMARY KEY NOT NULL,
	"project_code" text NOT NULL,
	"name_th" text NOT NULL,
	"name_en" text,
	"lon" double precision NOT NULL,
	"lat" double precision NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_projects" (
	"user_id" uuid NOT NULL,
	"project_code" text NOT NULL,
	CONSTRAINT "user_projects_user_id_project_code_pk" PRIMARY KEY("user_id","project_code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_project_approvals" ADD CONSTRAINT "campaign_project_approvals_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_project_approvals" ADD CONSTRAINT "campaign_project_approvals_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_project_approvals" ADD CONSTRAINT "campaign_project_approvals_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_targets" ADD CONSTRAINT "campaign_targets_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_targets" ADD CONSTRAINT "campaign_targets_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_targets" ADD CONSTRAINT "campaign_targets_route_id_route_refs_route_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."route_refs"("route_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_targets" ADD CONSTRAINT "campaign_targets_stop_id_stop_refs_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop_refs"("stop_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_targets" ADD CONSTRAINT "campaign_targets_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_owner_project_code_project_refs_project_code_fk" FOREIGN KEY ("owner_project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_advertiser_id_advertisers_id_fk" FOREIGN KEY ("advertiser_id") REFERENCES "public"."advertisers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_category_code_categories_code_fk" FOREIGN KEY ("category_code") REFERENCES "public"."categories"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creatives" ADD CONSTRAINT "creatives_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creatives" ADD CONSTRAINT "creatives_media_id_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_stop_id_stop_refs_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop_refs"("stop_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_daily" ADD CONSTRAINT "play_daily_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_daily" ADD CONSTRAINT "play_daily_creative_id_creatives_id_fk" FOREIGN KEY ("creative_id") REFERENCES "public"."creatives"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_logs" ADD CONSTRAINT "play_logs_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_logs" ADD CONSTRAINT "play_logs_creative_id_creatives_id_fk" FOREIGN KEY ("creative_id") REFERENCES "public"."creatives"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_category_blocks" ADD CONSTRAINT "project_category_blocks_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_category_blocks" ADD CONSTRAINT "project_category_blocks_category_code_categories_code_fk" FOREIGN KEY ("category_code") REFERENCES "public"."categories"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_category_blocks" ADD CONSTRAINT "project_category_blocks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_settings" ADD CONSTRAINT "project_settings_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_refs" ADD CONSTRAINT "route_refs_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stop_refs" ADD CONSTRAINT "route_stop_refs_route_id_route_refs_route_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."route_refs"("route_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stop_refs" ADD CONSTRAINT "route_stop_refs_stop_id_stop_refs_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop_refs"("stop_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stop_refs" ADD CONSTRAINT "stop_refs_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_projects" ADD CONSTRAINT "user_projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_projects" ADD CONSTRAINT "user_projects_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "campaign_targets_campaign_idx" ON "campaign_targets" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaign_targets_project_idx" ON "campaign_targets" USING btree ("project_code");--> statement-breakpoint
CREATE INDEX "campaigns_status_idx" ON "campaigns" USING btree ("status","starts_at");--> statement-breakpoint
CREATE INDEX "creatives_campaign_idx" ON "creatives" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "devices_project_idx" ON "devices" USING btree ("project_code");--> statement-breakpoint
CREATE UNIQUE INDEX "play_logs_dedupe_idx" ON "play_logs" USING btree ("device_id","client_log_id");--> statement-breakpoint
CREATE INDEX "play_logs_started_idx" ON "play_logs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "route_refs_project_idx" ON "route_refs" USING btree ("project_code");--> statement-breakpoint
CREATE INDEX "route_stop_refs_stop_idx" ON "route_stop_refs" USING btree ("stop_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "stop_refs_project_idx" ON "stop_refs" USING btree ("project_code");