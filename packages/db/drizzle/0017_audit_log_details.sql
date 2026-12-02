ALTER TABLE "audit_logs" ADD COLUMN "actor_kind" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "project_code" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "entity_label" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "parent_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "changes" jsonb;--> statement-breakpoint
CREATE INDEX "audit_logs_at_idx" ON "audit_logs" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_user_idx" ON "audit_logs" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "audit_logs_project_idx" ON "audit_logs" USING btree ("project_code","at");--> statement-breakpoint
CREATE INDEX "audit_logs_parent_idx" ON "audit_logs" USING btree ("parent_id");--> statement-breakpoint
-- เติมค่าให้ log เดิม: คนขับเลือกในแอป = device · โครงการของ log ที่ entity เป็นโครงการ/ประกาศ/เครื่อง
UPDATE "audit_logs" SET "actor_kind" = 'device' WHERE "user_id" IS NULL AND "detail" LIKE 'คนขับเลือกในแอป%';--> statement-breakpoint
UPDATE "audit_logs" SET "project_code" = "entity_id" WHERE "entity" = 'project' AND "entity_id" IS NOT NULL;--> statement-breakpoint
UPDATE "audit_logs" a SET "project_code" = e."project_code" FROM "emergency_broadcasts" e WHERE a."entity" = 'emergency' AND a."entity_id" = e."id"::text;--> statement-breakpoint
UPDATE "audit_logs" a SET "project_code" = coalesce(i."assigned_project_code", i."project_code") FROM "app_installs" i WHERE a."entity" = 'app_install' AND a."entity_id" = i."id"::text;--> statement-breakpoint
UPDATE "audit_logs" a SET "project_code" = c."owner_project_code", "entity_label" = c."name" FROM "campaigns" c WHERE a."entity" = 'campaign' AND a."entity_id" = c."id"::text;--> statement-breakpoint
UPDATE "audit_logs" a SET "parent_id" = cr."campaign_id"::text, "project_code" = c."owner_project_code", "entity_label" = c."name" FROM "creatives" cr JOIN "campaigns" c ON c."id" = cr."campaign_id" WHERE a."entity" = 'creative' AND a."entity_id" = cr."id"::text;--> statement-breakpoint
UPDATE "audit_logs" a SET "parent_id" = m."advertiser_id"::text, "entity_label" = m."original_name", "project_code" = adv."project_code" FROM "media_assets" m LEFT JOIN "advertisers" adv ON adv."id" = m."advertiser_id" WHERE a."entity" = 'media' AND a."entity_id" = m."id"::text;--> statement-breakpoint
-- ลบตามอายุ (AD-155): เรียกจากงาน purge · security definer = แอป (evt_app) ไม่ต้องมีสิทธิ์ DELETE ตารางนี้
CREATE OR REPLACE FUNCTION "public"."purge_audit_logs"(auth_days integer, other_days integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  IF auth_days < 30 OR other_days < 365 THEN RAISE EXCEPTION 'retention too short'; END IF;
  DELETE FROM audit_logs WHERE (entity = 'auth' AND at < now() - make_interval(days => auth_days))
    OR (entity <> 'auth' AND at < now() - make_interval(days => other_days));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;--> statement-breakpoint
-- กันแก้ย้อนหลัง: บัญชีแอปเพิ่ม/อ่านได้อย่างเดียว (setup-supabase.ts ถอนซ้ำหลังให้สิทธิ์ทั้งหมด)
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'evt_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs" FROM evt_app;
    REVOKE ALL ON FUNCTION "public"."purge_audit_logs"(integer, integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION "public"."purge_audit_logs"(integer, integer) TO evt_app;
  END IF;
END $$;
