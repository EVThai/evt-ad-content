# EVT Ad Content — Hand-off

สำหรับคนที่รับงานต่อ · อ่านไฟล์นี้ก่อน แล้วหยิบงานจาก [`TASK-QUEUE.md`](TASK-QUEUE.md) · บันทึกความคืบหน้าท้ายไฟล์ทุกครั้งที่ส่งงานต่อ

## 1. สถานะ ณ 2026-11-17

- มีโครงรีโปครบ: schema 20 ตาราง + migration `packages/db/drizzle/0000_init.sql`, API อุปกรณ์, API อัปโหลดสื่อ, cron, ตรรกะ manifest
- ผ่าน `pnpm check-types`, `next build` และ `pnpm test` (30 ข้อ, หัวข้อ 6) · CI รันทุก push/PR
- Git: remote `origin` = https://github.com/ahanthrik/evt-ad-content (branch `main`)
- มี login/logout + layout หลังบ้าน + เมนูตาม role + audit log (AD-007/008/009) — หน้าเมนูยังเป็นหน้าว่างที่บอกเลขงาน
- **ยังไม่มี:** Supabase/Vercel/R2 จริง (AD-003 – AD-006 ต้องมีคนสร้างบัญชี) · ยังไม่เคยทดสอบกับ Supabase จริง (ทดสอบกับ PGlite เท่านั้น)

## 2. เริ่มต้นบนเครื่อง

```powershell
cd C:\workspaces\evt-ad-content
pnpm install
copy apps\web\.env.example apps\web\.env.local   # แก้ค่าให้ครบ (ห้าม commit)
pnpm db:migrate                                   # ใช้ MIGRATION_DATABASE_URL (Session pooler 5432)
pnpm dev                                          # http://localhost:3010 · API ที่ /api/health
pnpm check-types
pnpm test                                         # test ทั้งหมดด้วย PGlite (manifest, auth, device)
```

ตั้งค่า Supabase ครั้งแรก: SQL Editor → `packages/db/scripts/supabase-setup.sql` (แก้รหัสผ่าน `evt_app` ก่อน) → `seed.sql` → `cron.sql` (D-7: Vercel Hobby ใช้ cron ได้วันละครั้ง จึงใช้ pg_cron)

สร้าง super_admin คนแรก (ข้ามถ้ามีแล้ว · ไม่ตั้ง `ADMIN_PASSWORD` = สุ่มและแสดงครั้งเดียว):

```powershell
$env:ADMIN_EMAIL = "you@evthai.com"; $env:ADMIN_DISPLAY_NAME = "ชื่อที่แสดง"
pnpm --filter @evt/ad-db create-admin
```

## 3. แผนที่โค้ด

| อยากรู้เรื่อง | ไฟล์ |
|---|---|
| โครงสร้างฐานข้อมูล (ต้นฉบับ) | `packages/db/src/drizzle/schema.ts` |
| enum / ลำดับความสำคัญ / ช่องทางต่อประเภทอุปกรณ์ | `packages/shared/src/enums.ts` |
| สเปก manifest + play log (สัญญากับแอป Android) | `packages/shared/src/manifest.ts` |
| **กฎว่าคอนเทนต์ไหนขึ้นที่ไหน** | `apps/web/src/server/manifest.ts` (`buildManifest`) |
| API อุปกรณ์ (`/api/device/*`) | `apps/web/src/server/routes/device.ts` |
| อัปโหลดสื่อ (`/api/admin/media/*`) + สเปกไฟล์ | `apps/web/src/server/routes/admin-media.ts` (`MEDIA_LIMITS`) |
| งานเบื้องหลัง (`/api/cron/*`) | `apps/web/src/server/jobs.ts` |
| sync จาก Station API | `apps/web/src/server/station-api.ts` |
| session หลังบ้าน (API) | `apps/web/src/server/auth.ts` (`requireAdmin`, `loadSessionUser`) |
| login / logout / me / เปลี่ยนรหัส | `apps/web/src/server/routes/auth.ts` · หน้า `src/app/login/`, `src/app/account/password/` |
| จัดการผู้ใช้ | `apps/web/src/server/routes/admin-users.ts` · `server/users.ts` · หน้า `(admin)/users/` · นโยบายรหัส `server/password.ts` |
| session ในหน้า Next | `apps/web/src/server/page-auth.ts` (`requireUser` — **ทุก page ต้องเรียกเอง**) |
| กันหน้าที่ไม่มี cookie | `apps/web/src/proxy.ts` (Next 16 เรียก middleware ว่า proxy) |
| เมนู + role ที่เห็น | `apps/web/src/app/(admin)/nav.ts` · ตรวจสิทธิ์หน้า `requireSection(href)` ใน `section.tsx` |
| audit log | `apps/web/src/server/audit.ts` (`audit()`) |
| R2 presigned URL | `apps/web/src/server/r2.ts` |
| ทุก route เข้า Hono ที่ | `apps/web/src/app/api/[[...route]]/route.ts` → `src/server/app.ts` |

## 4. API ที่มีแล้ว

| Method | Path | ยืนยันตัวตน | หน้าที่ |
|---|---|---|---|
| GET | `/api/health` | — | ตรวจ DB |
| POST | `/api/auth/login` | — | `{email, password}` → cookie `evt_ad_session` 12 ชม. · ผิด 5 ครั้ง/15 นาที/อีเมล → 429 |
| POST | `/api/auth/logout` | session | ลบ session + cookie |
| GET | `/api/auth/me` | session | ผู้ใช้ปัจจุบัน + role + โครงการ |
| POST | `/api/auth/password` | session | `{current, next}` เปลี่ยนรหัสตัวเอง · เครื่องอื่นหลุด |
| GET / POST | `/api/admin/users` | super_admin | รายชื่อ + โครงการ / สร้างบัญชี → คืนรหัสชั่วคราวครั้งเดียว |
| PATCH | `/api/admin/users/:id` | super_admin | ชื่อ, role, เปิด-ปิด, โครงการ (เปลี่ยนสิทธิ์ = session หลุด) |
| POST | `/api/admin/users/:id/reset-password` | super_admin | รหัสชั่วคราวใหม่ครั้งเดียว |
| GET | `/api/device/manifest` | `x-device-key` | manifest + ETag (ส่ง `If-None-Match` → 304) · อัปเดต last_seen |
| GET | `/api/device/media/:id` | `x-device-key` | 302 ไป R2 presigned URL |
| POST | `/api/device/play-logs` | `x-device-key` | log เป็นชุด (≤ 500) · ส่งซ้ำได้ |
| PUT | `/api/device/fcm-token` | `x-device-key` | token สำหรับประกาศฉุกเฉิน |
| POST | `/api/admin/media/upload-url` | session | สร้างแถว media + presigned PUT |
| POST | `/api/admin/media/:id/complete` | session | ยืนยัน sha256 → สื่อพร้อมใช้ |
| GET | `/api/cron/:job` | `Bearer CRON_SECRET` | `sync-refs`, `rollup-plays`, `purge` |

## 5. กติกาที่ต้องรู้

- **ข้อมูลโครงการ/สาย/ป้ายห้ามแก้ที่นี่** — แก้ใน evt-fleet-mangement แล้วรอ `sync-refs` (ไม่ลบแถว แค่ `active=false`)
- **กฎ manifest** (ทดสอบแล้ว): `project_pr` เฉพาะโครงการเจ้าของ · `network_ad` ตกถ้าหมวดถูกบล็อก หรือโครงการต้องอนุมัติแต่ยังไม่อนุมัติ · `system` ขึ้นทุกที่ · จอป้ายกรอง target ระดับสาย/ป้ายตามป้ายที่ติดตั้ง · เสียงตามสาย target ระดับป้าย = geofence (รัศมีเริ่มต้น 300 m) · creative ต้องตรงช่องทางของอุปกรณ์ · สื่อที่ยังไม่มี sha256 หรือถูกลบจะไม่ออก
- ETag ไม่รวม `generatedAt` → เปลี่ยนเฉพาะเมื่อเนื้อหาเปลี่ยน
- เวลาในวัน (`daily_start/end`) เป็นเวลาไทย · timestamp เก็บ timestamptz · รายงานรายวันตัดวันตาม Asia/Bangkok
- แก้ schema: แก้ `schema.ts` → `pnpm db:generate` → ตรวจ SQL → `pnpm db:migrate`
- PDPA: ไม่เก็บข้อมูลผู้โดยสาร พิกัดดิบ หรือผู้ติดต่อของผู้ลงโฆษณา · ค่า secret ใส่ Vercel แบบ Sensitive เท่านั้น
- R2: bucket private เสมอ · ห้ามใช้ `r2.dev` ใน production · bucket `evt-ad-media` อยู่ในบัญชี Cloudflare ส่วนตัว (Ahanthrik@gmail.com) ช่วง dev — ย้ายไปบัญชีองค์กรก่อน production
- CORS ของ R2: แก้ `infra/r2-cors.json` แล้ว `npx wrangler r2 bucket cors set evt-ad-media --file infra/r2-cors.json` (เพิ่มโดเมน Vercel หลัง AD-005)
- ทุก route ที่แก้ข้อมูลต้องเรียก `audit()` (ส่ง `tx` ถ้าอยู่ใน transaction) · audit ไม่เก็บ IP / อีเมลที่พิมพ์ (เก็บ sha256) / รหัสผ่าน / key
- บัญชีที่สร้าง/รีเซ็ตโดย super_admin (และจาก `create-admin`) ใช้รหัสชั่วคราว → API หลังบ้านตอบ 403 `password_change_required` และหน้าเว็บพาไป `/account/password` จนกว่าจะเปลี่ยนรหัส · route ใหม่ที่ต้องใช้ได้ระหว่างนั้นต้องตั้ง `allowMustChangePassword`
- หน้าใหม่ในหลังบ้าน: วางใน `src/app/(admin)/` → เพิ่มใน `NAV` → เรียก `requireSection(href)` ต้นหน้า (ไม่มีสิทธิ์ = 404)

## 6. TODO ที่ทิ้งไว้ในโค้ด

| ที่ | เรื่อง | งาน |
|---|---|---|
| `routes/admin-media.ts` | HeadObject ตรวจขนาดจริงใน R2 ก่อนเปิดใช้ | AD-103 |
| `server/manifest.ts` | เสียงตามสาย + target ระดับสาย ยังปล่อยผ่านทั้งโครงการ | AD-501 |
| `routes/auth.ts` | การล็อก 15 นาทีต่ออีเมลอาจถูกใช้กันเจ้าของบัญชีไม่ให้ login ได้ | — |

Test (`apps/web/tests/`, รันด้วย PGlite + migration จริง ไม่ต้องมี Postgres/R2): `manifest.test.mts` กฎ `buildManifest` 16 ข้อ · `auth.test.mts` login/audit/จำกัด login ผิด · `device.test.mts` API อุปกรณ์ · ตัวช่วยสร้าง DB อยู่ที่ `tests/helpers/db.mts` · CI (`.github/workflows/ci.yml`) รัน `check-types` + `test` ทุก push/PR

## 7. ข้อควรระวัง

- pnpm 11 มีการหน่วงแพ็กเกจที่เพิ่งออก (minimum release age) — ถ้า `pnpm install` เพิ่ม `minimumReleaseAgeExclude` ใน `pnpm-workspace.yaml` ให้ตรวจแล้ว commit
- `nodeLinker: hoisted` เหมือน evt-office (deploy Next.js บน Vercel ได้ตรงๆ)
- Vercel รับ request body ประมาณ 4.5 MB → ไฟล์สื่อต้องอัปโหลดตรงเข้า R2 เสมอ
- Supabase แผนฟรีไม่มี backup อัตโนมัติ (O-2)

## 8. ผู้เกี่ยวข้อง / รีโปที่เกี่ยวข้อง

| | |
|---|---|
| evt-fleet-mangement | ต้นทางโครงการ/สาย/ป้าย + Station API (`docs/api/station-api.md`) |
| evt-station-announcer | แอปเสียงตามสาย (Kotlin, Compose, Room, Retrofit, TTS, Firebase) — งานเฟส 2 |
| evt-office | ต้นแบบการ deploy Vercel + Supabase (`docs/VERCEL-SUPABASE.md`) |
| Claude project "evt-station-announcer" | `claude/ad-platform-stack-recommendation.md` — เหตุผลการเลือก stack |

## 9. บันทึกความคืบหน้า

| วันที่ | ใคร | ทำอะไร | ส่งต่อ |
|---|---|---|---|
| 2026-11-17 | Claude (กับ Ahanthrik) | concept, เลือก stack, scaffold รีโป, roadmap/plan/คิวงาน/hand-off | เริ่ม AD-002 → AD-007 |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-002: merge commit README ของ GitHub (ประวัติไม่เชื่อมกัน) แล้ว push `main` | AD-003 (Supabase) / AD-004 (R2) |
| 2026-11-17 | Claude (กับ Ahanthrik) | บันทึกการตัดสินใจ D-1, D-2, D-4, D-5 (บางส่วน), D-7, D-8 ใน PROJECT-PLAN · ปลด AD-104/109/110/301/405 เป็นรอเริ่ม | ค้าง D-3 (ชื่อโครงการนำร่อง), D-6 · ⚠ O-1 Vercel Hobby ห้ามใช้เชิงพาณิชย์ |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-007 login/logout + create-admin · AD-009 audit log + จำกัด login ผิด · AD-008 layout/เมนูตาม role/proxy · ทดสอบ `smoke:auth` 15 ข้อ + `next dev` กับ PGlite (redirect, สิทธิ์ 3 role, open redirect) | เฟส 0 ที่เหลือ AD-003 – AD-006 ต้องมีคนสร้าง Supabase/R2/Vercel/Station key · โค้ดถัดไป AD-113/114/115 หรือ AD-101 |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-113 โหลดสื่อได้เฉพาะใน manifest · AD-114 play log กรอง creative + ตอบ `rejected` · AD-115 `pnpm test` 30 ข้อ + CI | แจ้งทีมแอป Android: play-logs ตอบ `{accepted, rejected}` แล้ว (AD-206) · งานถัดไปที่ไม่ต้องรอ infra: AD-101 จัดการผู้ใช้ (+ role `ad_approver` ตาม D-8) |
| 2026-11-17 | Claude (กับ Ahanthrik) | D-3: โครงการนำร่อง = จุฬาลงกรณ์มหาวิทยาลัย → AD-404 รอเริ่ม | ค้าง D-5 (ระดับเสียง/ขนาดไฟล์), D-6 |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-004 สร้าง bucket R2 + CORS (ค้าง API token/billing alert) · AD-101 จัดการผู้ใช้ + role `ad_approver` + บังคับเปลี่ยนรหัสชั่วคราว (migration `0001`) · `pnpm test` 43 ข้อ + ทดสอบบน `next dev` | ต้องรัน `pnpm db:migrate` เมื่อมี Supabase (0000 + 0001) · งานถัดไปที่ไม่ต้องรอ infra: AD-105 ผู้ลงโฆษณา, AD-102 โครงการ |
