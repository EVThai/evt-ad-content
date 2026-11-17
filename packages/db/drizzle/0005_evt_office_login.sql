ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "evt_username" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_evt_username_unique" UNIQUE("evt_username");