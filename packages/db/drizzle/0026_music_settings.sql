CREATE TABLE "music_project_devices" (
	"project_code" text NOT NULL,
	"install_id" text NOT NULL,
	CONSTRAINT "music_project_devices_project_code_install_id_pk" PRIMARY KEY("project_code","install_id")
);
--> statement-breakpoint
CREATE TABLE "music_project_settings" (
	"project_code" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"all_devices" boolean DEFAULT true NOT NULL,
	"default_volume_pct" smallint DEFAULT 50 NOT NULL,
	"volume_set_at" timestamp with time zone,
	"hours" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tracks_per_set" smallint,
	"rest_minutes" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "music_project_devices" ADD CONSTRAINT "music_project_devices_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_project_devices" ADD CONSTRAINT "music_project_devices_install_id_app_installs_install_id_fk" FOREIGN KEY ("install_id") REFERENCES "public"."app_installs"("install_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_project_settings" ADD CONSTRAINT "music_project_settings_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_project_settings" ADD CONSTRAINT "music_project_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;