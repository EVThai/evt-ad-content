CREATE TABLE "app_location_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"app_install_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy_m" real,
	"speed_kmh" real,
	"bearing" real,
	"route_id" integer
);
--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "location_lat" double precision;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "location_lng" double precision;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "location_accuracy_m" real;--> statement-breakpoint
ALTER TABLE "app_installs" ADD COLUMN "location_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_location_logs" ADD CONSTRAINT "app_location_logs_app_install_id_app_installs_id_fk" FOREIGN KEY ("app_install_id") REFERENCES "public"."app_installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_location_logs_install_at_idx" ON "app_location_logs" USING btree ("app_install_id","at");--> statement-breakpoint
CREATE INDEX "app_location_logs_at_idx" ON "app_location_logs" USING btree ("at");