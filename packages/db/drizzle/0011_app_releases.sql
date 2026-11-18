CREATE TABLE "app_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_code" integer NOT NULL,
	"version_name" text NOT NULL,
	"notes" text,
	"r2_key" text NOT NULL,
	"bytes" bigint NOT NULL,
	"sha256" text,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "app_releases_version_code_unique" UNIQUE("version_code"),
	CONSTRAINT "app_releases_r2_key_unique" UNIQUE("r2_key")
);
--> statement-breakpoint
ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;