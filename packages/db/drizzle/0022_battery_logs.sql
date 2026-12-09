CREATE TABLE "app_battery_daily" (
	"day" date NOT NULL,
	"app_install_id" uuid NOT NULL,
	"samples" integer NOT NULL,
	"min_pct" smallint NOT NULL,
	"max_pct" smallint NOT NULL,
	"avg_pct" real NOT NULL,
	"drain_pct_per_hour" real,
	"drain_on_route_pct_per_hour" real,
	"drain_dongle_pct_per_hour" real,
	"unplugged_minutes" integer NOT NULL,
	"charging_minutes" integer NOT NULL,
	"charging_drain_minutes" integer NOT NULL,
	"low_events" integer NOT NULL,
	"max_temp_c" real,
	CONSTRAINT "app_battery_daily_day_app_install_id_pk" PRIMARY KEY("day","app_install_id")
);
--> statement-breakpoint
CREATE TABLE "app_battery_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"app_install_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"pct" smallint NOT NULL,
	"charging" boolean,
	"plugged" text,
	"temp_c" real,
	"on_route" boolean,
	"dongle" boolean
);
--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "battery_logged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_battery_daily" ADD CONSTRAINT "app_battery_daily_app_install_id_app_installs_id_fk" FOREIGN KEY ("app_install_id") REFERENCES "public"."app_installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_battery_logs" ADD CONSTRAINT "app_battery_logs_app_install_id_app_installs_id_fk" FOREIGN KEY ("app_install_id") REFERENCES "public"."app_installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_battery_logs_install_at_idx" ON "app_battery_logs" USING btree ("app_install_id","at");--> statement-breakpoint
CREATE INDEX "app_battery_logs_at_idx" ON "app_battery_logs" USING btree ("at");