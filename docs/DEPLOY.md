# ขึ้นระบบ EVT Ad Content (Supabase + R2 + Vercel)

ทำตามลำดับ · ข้อมูลและการประมวลผลอยู่ที่ Singapore ทั้งหมด (แนวเดียวกับ evt-office `docs/VERCEL-SUPABASE.md`)
งานในคิว: AD-003 (Supabase) · AD-004 (R2) · AD-005 (Vercel) · AD-006 (Station API + งานเบื้องหลัง)

> รหัสผ่าน / key ทุกตัวในเอกสารนี้: เก็บในที่เก็บรหัสผ่านของบริษัท · ห้าม commit · ห้ามส่งทางแชตกลุ่มหรืออีเมล

## 0. ตัดสินใจก่อนเริ่ม

| เรื่อง | ตัวเลือก | หมายเหตุ |
| --- | --- | --- |
| บัญชี Vercel | team `evt-dev` (ที่ evt-office อยู่) หรือบัญชีส่วนตัว | แผน Hobby ห้ามใช้เชิงพาณิชย์ (O-1) — ใช้ทดสอบ/นำร่องได้ ก่อน production ต้องย้ายไปบัญชีองค์กร |
| org ของ Supabase | org เดียวกับ evt-office | แผนฟรีมีได้ 2 project ต่อ org |
| โดเมน | เช่น `ads.evthai.com` หรือ `<project>.vercel.app` ไปก่อน | ใช้ใน CORS ของ R2, `AD_CONTENT_URL` ของ evt-office และ `AD_API_BASE_URL` ของแอป |

## 1. Supabase (AD-003)

1. New project — **Region: Southeast Asia (Singapore)** (เปลี่ยนภายหลังไม่ได้) · ตั้งรหัสผ่าน `postgres` ยาวๆ
2. ส่วน **Security** ตอนสร้าง: **ปิด** *Enable Data API* · **ปิด** *Automatically expose new tables* · **ปิด** *Enable automatic RLS*
   — แอปไม่ใช้ PostgREST / Supabase Auth · ถ้า RLS เปิด แอปจะอ่าน/เขียนอะไรไม่ได้
3. Project Settings → Database → SSL: เปิด *Enforce SSL* (แอปมี Supabase Root CA ในโค้ดแล้ว)
4. Connect → จด **project ref** และ **pooler host** (เช่น `aws-1-ap-southeast-1.pooler.supabase.com`)
5. ตั้งฐานข้อมูล — คำสั่งเดียว รันซ้ำได้ (หลังมี migration ใหม่ก็รันคำสั่งเดิม):

   ```bash
   MIGRATION_DATABASE_URL='postgresql://postgres.<ref>:<รหัส postgres>@<pooler host>:5432/postgres' \
   EVT_APP_PASSWORD='<รหัสผ่านยาวๆ สำหรับ evt_app>' \
   pnpm --filter @evt/ad-db exec tsx scripts/setup-supabase.ts
   ```

   PowerShell: `$env:MIGRATION_DATABASE_URL='...'; $env:EVT_APP_PASSWORD='...'; pnpm --filter @evt/ad-db exec tsx scripts/setup-supabase.ts`

   รหัส `evt_app` ตั้งตอนสร้างบัญชีครั้งแรกเท่านั้น — รันซ้ำ (มี migration ใหม่) ไม่เปลี่ยนรหัส จึงไม่กระทบแอปที่ทำงานอยู่ · จะเปลี่ยนรหัสให้ใส่ `RESET_EVT_APP_PASSWORD=1` แล้วแก้ `DATABASE_URL` ใน Vercel ตาม

   ทำ: migrate ทั้งหมด → สร้างบัญชี `evt_app` (สิทธิ์อ่าน/เขียนข้อมูล ไม่ใช่เจ้าของตาราง) → timezone `Asia/Bangkok` → ถอนสิทธิ์ `anon`/`authenticated` → หมวดโฆษณาเริ่มต้น
   ผลที่ควรเห็น: `✓ migrate` · `✓ บัญชี evt_app` · `✓ timezone` · `✓ ถอนสิทธิ์ anon, authenticated` · `✓ หมวดโฆษณาเริ่มต้น`

6. `DATABASE_URL` ของแอป = **Transaction pooler (6543)** + `evt_app`:
   `postgresql://evt_app.<ref>:<EVT_APP_PASSWORD>@<pooler host>:6543/postgres`

ไม่ต้องสร้างบัญชีผู้ดูแลในฐานข้อมูล — login ด้วยบัญชี EVT Staff Portal (ผู้ดูแลระบบของ evt-office = ผู้ดูแลระบบที่นี่)

## 2. Cloudflare R2 (AD-004)

bucket `evt-ad-media` สร้างแล้ว (private, APAC, ปิด r2.dev) — เหลือ:

1. R2 → Manage API tokens → Create → **Object Read & Write** · จำกัดเฉพาะ bucket `evt-ad-media` → ได้ `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (+ `R2_ACCOUNT_ID` จากหน้า R2)
2. CORS: เพิ่มโดเมนของเว็บใน `infra/r2-cors.json` (ข้อ `origins`) แล้ว
   `npx wrangler r2 bucket cors set evt-ad-media --file infra/r2-cors.json`
3. Billing → แจ้งเตือนค่าใช้จ่าย (O-5)
4. ⚠ ตอนนี้ bucket อยู่ในบัญชีส่วนตัว — ย้ายไปบัญชีองค์กรก่อน production

## 3. Vercel (AD-005)

1. New Project → import `ahanthrik/evt-ad-content` → **Root Directory** `apps/web` · Framework **Next.js** · Production Branch `main`
2. Function Region = Singapore (`sin1`) — ตั้งใน `apps/web/vercel.json` แล้ว ตรวจซ้ำใน Settings → Functions
3. Environment Variables (Production · Sensitive) — ครบตาม `apps/web/.env.example`:

   | ตัวแปร | ค่า |
   | --- | --- |
   | `DATABASE_URL` | ข้อ 1.6 (6543 + `evt_app`) |
   | `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | ข้อ 2.1 |
   | `R2_BUCKET` | `evt-ad-media` |
   | `STATION_API_BASE_URL` / `STATION_API_KEY` | ข้อ 5 |
   | `CRON_SECRET` | สุ่มยาวๆ เช่น `openssl rand -base64 32` (ใช้ซ้ำในข้อ 6) |
   | `EVT_OFFICE_API_URL` | `https://evt-office-api.vercel.app` (จนกว่า `api.evthai.com` จะมี DNS) |
   | `EVT_OFFICE_PORTAL_URL` | URL หน้า portal ของ evt-office |
   | `FCM_SERVICE_ACCOUNT_JSON` | ไม่ตั้งได้ (ประกาศฉุกเฉินไปถึงอุปกรณ์ในรอบ sync ปกติ) |

   **ห้ามตั้ง `R2_ACCOUNT_ID` ว่าง** — ไม่มีค่า = ระบบพยายามเก็บไฟล์ในเครื่อง ซึ่งปิดใน production (อัปโหลดจะล้ม)
4. Deploy → ตรวจ `https://<โดเมน>/api/health` → `{"status":"ok","db":"ok"}`

## 4. evt-office

1. Vercel project `evt-office` (frontend): ตั้ง `AD_CONTENT_URL=https://<โดเมน>` → redeploy — เมนู "เปิดระบบ EVT Ad Content" จะเป็นปุ่ม
2. Supabase ของ evt-office: สร้างเมนูย่อย 4 เมนูใต้ "EVT Ad Content" ตาม `packages/evt-office-db/scripts/data/menus.json`
   (`/ad-content/admin` · `/ad-content/sales` · `/ad-content/approver` · `/ad-content/project-admin`) แล้วให้สิทธิ์กลุ่ม
   — ผู้ใช้ได้บทบาทสูงสุดจากเมนูที่มีสิทธิ์ · ผู้ดูแลระบบของ evt-office = ผู้ดูแลระบบที่นี่เสมอ

## 5. Station API + ข้อมูลโครงการ (AD-006)

1. ขอ Station API key ของระบบนี้จากทีม evt-fleet-mangement (แยกจาก key ของแอป) → ใส่ `STATION_API_BASE_URL` / `STATION_API_KEY` ใน Vercel
2. login → เมนู **โครงการ** → กด **ดึงข้อมูลโครงการ** — ได้โครงการ/สาย/ป้าย + ผู้ลงโฆษณาของแต่ละโครงการ

## 6. งานเบื้องหลัง (cron)

Vercel Hobby ตั้ง cron ได้วันละครั้ง แต่ `rollup-plays` ต้องรันทุกชั่วโมง → ใช้ **pg_cron ของ Supabase**:
เปิด `packages/db/scripts/cron.sql` แทน `<CRON_SECRET>` และ `<web-domain>` แล้วรันใน SQL Editor ของ Supabase
(sync-refs 03:10 · purge 03:40 · purge-media 03:50 · rollup-plays ทุกชั่วโมง นาทีที่ 17)

## 7. ตรวจหลังขึ้นระบบ

- [ ] `/api/health` → ok
- [ ] login ด้วยบัญชี portal → เห็นบทบาทถูกต้อง (ทดสอบบัญชีละบทบาท)
- [ ] เมนูโครงการ → ดึงข้อมูลได้ · หน้าผู้ลงโฆษณา/สื่อ → อัปโหลดรูป/วิดีโอได้ (ไฟล์ขึ้น R2)
- [ ] สร้างแคมเปญทดสอบ → ส่งอนุมัติ → อนุมัติ
- [ ] เมนู **อุปกรณ์** → "Key แอป StationAnnouncer" → ออก key
- [ ] `curl -H "x-api-key: <key>" https://<โดเมน>/api/station/projects/<code>/ads` → เห็นแคมเปญทดสอบ
- [ ] ดูใน Supabase → Database → Cron Jobs ว่างานรันสำเร็จ

## 8. แอป StationAnnouncer

ใน `local.properties` ของแอป แล้ว build release:

```properties
AD_API_BASE_URL=https://<โดเมน>/api/station/
AD_API_KEY=<key จากหน้าอุปกรณ์>
```

(build debug: เพิ่ม `USE_MOCK_ADS=false` เพื่อเรียกเซิร์ฟเวอร์จริง) · ต้องเป็น HTTPS — Android ไม่ยอม http
