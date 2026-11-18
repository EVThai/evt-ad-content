CREATE TABLE "app_installs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"install_id" text NOT NULL,
	"project_code" text,
	"app_version" text,
	"label" text,
	"last_ad_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_installs_install_id_unique" UNIQUE("install_id")
);
--> statement-breakpoint
ALTER TABLE "app_installs" ADD CONSTRAINT "app_installs_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;