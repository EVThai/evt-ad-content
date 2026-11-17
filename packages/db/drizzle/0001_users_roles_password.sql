ALTER TYPE "public"."user_role" ADD VALUE 'ad_approver';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;