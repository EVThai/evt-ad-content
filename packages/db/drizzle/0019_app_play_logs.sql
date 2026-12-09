CREATE TABLE "app_play_daily" (
	"day" date NOT NULL,
	"install_id" text NOT NULL,
	"creative_id" uuid NOT NULL,
	"project_code" text NOT NULL,
	"plays" integer NOT NULL,
	"completed_plays" integer NOT NULL,
	"total_ms" bigint NOT NULL,
	CONSTRAINT "app_play_daily_day_install_id_creative_id_project_code_pk" PRIMARY KEY("day","install_id","creative_id","project_code")
);
--> statement-breakpoint
CREATE TABLE "app_play_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"install_id" text NOT NULL,
	"client_log_id" text NOT NULL,
	"creative_id" uuid NOT NULL,
	"project_code" text NOT NULL,
	"route_id" integer,
	"started_at" timestamp with time zone NOT NULL,
	"played_ms" integer NOT NULL,
	"completed" boolean NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_play_daily" ADD CONSTRAINT "app_play_daily_creative_id_creatives_id_fk" FOREIGN KEY ("creative_id") REFERENCES "public"."creatives"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_play_daily" ADD CONSTRAINT "app_play_daily_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_play_logs" ADD CONSTRAINT "app_play_logs_creative_id_creatives_id_fk" FOREIGN KEY ("creative_id") REFERENCES "public"."creatives"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_play_logs" ADD CONSTRAINT "app_play_logs_project_code_project_refs_project_code_fk" FOREIGN KEY ("project_code") REFERENCES "public"."project_refs"("project_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_play_daily_install_idx" ON "app_play_daily" USING btree ("install_id");--> statement-breakpoint
CREATE UNIQUE INDEX "app_play_logs_dedupe_idx" ON "app_play_logs" USING btree ("install_id","client_log_id");--> statement-breakpoint
CREATE INDEX "app_play_logs_started_idx" ON "app_play_logs" USING btree ("started_at");