-- ตั้งค่า Supabase หลัง migrate ครั้งแรก (รันใน SQL Editor ด้วย postgres) — แนวเดียวกับ evt-office docs/VERCEL-SUPABASE.md
-- ตอนสร้าง project: Region Singapore · ปิด Data API · ปิด Automatically expose new tables · ปิด automatic RLS

-- 1) บัญชีที่แอปใช้ (ไม่ใช่เจ้าของตาราง) — เปลี่ยนรหัสผ่านก่อนรัน
create role evt_app login password '<ตั้งรหัสผ่านยาวๆ>';
alter role evt_app set timezone = 'Asia/Bangkok';
grant usage on schema public to evt_app;
grant select, insert, update, delete on all tables in schema public to evt_app;
grant usage, select on all sequences in schema public to evt_app;
alter default privileges in schema public grant select, insert, update, delete on tables to evt_app;
alter default privileges in schema public grant usage, select on sequences to evt_app;

-- 2) timezone ของฐานข้อมูล
alter database postgres set timezone = 'Asia/Bangkok';

-- 3) ถอนสิทธิ์ PostgREST เผื่อมีคนเปิด Data API ภายหลัง
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
