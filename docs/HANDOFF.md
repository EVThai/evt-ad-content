# EVT Ad Content — Hand-off

สำหรับคนที่รับงานต่อ · อ่านไฟล์นี้ก่อน แล้วหยิบงานจาก [`TASK-QUEUE.md`](TASK-QUEUE.md) · บันทึกความคืบหน้าท้ายไฟล์ทุกครั้งที่ส่งงานต่อ

## 1. สถานะ ณ 2026-11-17

- มีโครงรีโปครบ: schema 20 ตาราง + migration `packages/db/drizzle/0000_init.sql`, API อุปกรณ์, API อัปโหลดสื่อ, cron, ตรรกะ manifest
- ผ่าน `pnpm check-types`, `next build` และ `pnpm test` (116 ข้อ, หัวข้อ 6) · CI รันทุก push/PR · migration ถึง `0004`
- Git: remote `origin` = https://github.com/ahanthrik/evt-ad-content · ทำงานบน branch `dev` แล้ว merge เข้า `main` · CI ผ่านครั้งแรก 2026-11-17
- **หลังบ้านเฟส 1 ครบ (AD-101 – AD-115)** + รายงาน PoP (AD-401), สถานะอุปกรณ์ (AD-402), ลบ object R2 (AD-403), ประกาศฉุกเฉินฝั่งหลังบ้าน (AD-207): ผู้ใช้, โครงการ, คลังสื่อ, ผู้ลงโฆษณา, แคมเปญ (ข้อมูล/สื่อ/พื้นที่/workflow), กล่องอนุมัติของโครงการ, อุปกรณ์ + key, ดูตัวอย่าง manifest
- R2 bucket `evt-ad-media` สร้างแล้ว (AD-004) แต่ยังไม่มี API token → ยังไม่เคยอัปโหลดเข้า R2 จริง
- **ยังไม่มี:** Supabase/Vercel จริง (AD-003, AD-005, AD-006) · ทดสอบกับ PGlite และ `next dev` + PGlite เท่านั้น

## 2. เริ่มต้นบนเครื่อง

```powershell
cd C:\workspaces\evt-ad-content
pnpm install
copy apps\web\.env.example apps\web\.env.local   # แก้ค่าให้ครบ (ห้าม commit)
pnpm db:migrate                                   # ใช้ MIGRATION_DATABASE_URL (Session pooler 5432)
pnpm --filter @evt/ad-db seed:dev               # บัญชี local: admin / user รหัส P@ssw0rd (ปฏิเสธถ้าเป็น production/Supabase)
pnpm dev                                          # http://localhost:3010 · API ที่ /api/health
pnpm check-types
pnpm test                                         # test ทั้งหมดด้วย PGlite (apps/web/tests/*.test.mts)
$env:E2E_DATABASE_URL = "postgresql://postgres:<รหัส>@127.0.0.1:5432/evt_ad_content_e2e"
pnpm --filter @evt/ad-web e2e                     # Playwright (AD-158) · ทุกรอบเริ่มด้วย db.setup.ts ล้างฐานข้อมูล *_e2e · report: apps/web/e2e/.report · e2e:ui / e2e:reset
pnpm --filter @evt/ad-web e2e:dev                 # smoke test เว็บ dev ที่เปิดอยู่ (localhost:3010) อ่านอย่างเดียว · บัญชี admin/user ของ seed:dev · e2e:dev:ui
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
| API โฆษณาของแอป StationAnnouncer (`/api/station/*`) | `apps/web/src/server/routes/station.ts` · กฎเลือกโฆษณา `buildStationAds` ใน `server/manifest.ts` |
| คลังสื่อ (`/api/admin/media/*`) | `apps/web/src/server/routes/admin-media.ts` · หน้า `(admin)/media/` (sha256 + metadata ใน browser) |
| สเปกไฟล์ (D-5) ใช้ร่วม browser/API | `packages/shared/src/media-spec.ts` (`MEDIA_LIMITS`, `mediaSpecProblems`) |
| แคมเปญ: กติกาข้อมูล + ใครแก้อะไรได้ | `apps/web/src/server/campaigns.ts` (`KINDS_BY_ROLE`, `canManage`, `EDITABLE_STATUSES`) |
| workflow สถานะแคมเปญ | `apps/web/src/server/workflow.ts` (ตาราง `TRANSITIONS`) |
| route แคมเปญ / สื่อในแคมเปญ / พื้นที่ | `routes/admin-campaigns.ts`, `admin-creatives.ts`, `admin-targets.ts` · หน้า `(admin)/campaigns/` |
| กล่องอนุมัติของโครงการ | `routes/admin-approvals.ts` · หน้า `(admin)/approvals/` |
| ตั้งค่าโครงการ | `server/projects.ts`, `routes/admin-projects.ts` · หน้า `(admin)/projects/` |
| ผู้ลงโฆษณา | `routes/admin-advertisers.ts` · หน้า `(admin)/advertisers/` |
| อุปกรณ์ + key + ดูตัวอย่าง manifest | `routes/admin-devices.ts` · หน้า `(admin)/devices/` |
| เพลงพื้นหลัง (AD-177) + ตั้งค่าการเล่น (AD-178) | `server/music.ts` (`buildMusicPlaylist`, `listMusicTracks`, `buildMusicPlayback`, `getMusicSettings`) · ตรวจค่า `packages/shared/src/music-playback.ts` · `routes/admin-music.ts` · หน้า `(admin)/music/` · สเปก `MUSIC_LIMITS` ใน `media-spec.ts` |
| งานเบื้องหลัง (`/api/cron/*`) | `apps/web/src/server/jobs.ts` |
| sync จาก Station API | `apps/web/src/server/station-api.ts` |
| session หลังบ้าน (API) | `apps/web/src/server/auth.ts` (`requireAdmin`, `loadSessionUser`) |
| login ด้วยบัญชี EVT Staff Portal (AD-117) | `apps/web/src/server/evt-office.ts` (เรียก `/api/mobile/auth/login`, `/me`, `/logout` ของ evt-office) · โหมดเลือกด้วย `EVT_OFFICE_API_URL` |
| login / logout / me / เปลี่ยนรหัส | `apps/web/src/server/routes/auth.ts` · หน้า `src/app/login/`, `src/app/account/password/` |
| จัดการผู้ใช้ | `apps/web/src/server/routes/admin-users.ts` · `server/users.ts` · หน้า `(admin)/users/` · นโยบายรหัส `server/password.ts` |
| session ในหน้า Next | `apps/web/src/server/page-auth.ts` (`requireUser` — **ทุก page ต้องเรียกเอง**) |
| กันหน้าที่ไม่มี cookie | `apps/web/src/proxy.ts` (Next 16 เรียก middleware ว่า proxy) |
| เมนู + role ที่เห็น | `apps/web/src/app/(admin)/nav.ts` · ตรวจสิทธิ์หน้า `requireSection(href)` ใน `section.tsx` |
| audit log — บันทึก | `apps/web/src/server/audit.ts` (`audit()`, `diffChanges`, อายุการเก็บ `AUDIT_RETENTION_DAYS`) |
| audit log — ค้นหา/CSV/หน้าเว็บ | `server/audit-log.ts` (สิทธิ์ `visibleTo`) · ป้ายชื่อ `server/audit-labels.ts` · route `routes/admin-audit.ts` · หน้า `(admin)/audit/` (ส่วนประวัติ `audit-history.tsx`) |
| R2 presigned URL / HeadObject | `apps/web/src/server/r2.ts` (route เรียกผ่าน `storage` — test แทนที่ได้) |
| E2E (Playwright) | `apps/web/playwright.config.ts` · `apps/web/e2e/` (`db.setup.ts` → `reset-db.ts` = ล้าง + migration + ข้อมูลตั้งต้น (project แรก ทุกวิธีรันจึงได้ฐานข้อมูลใหม่) · `auth.setup.ts` = cookie ต่อบทบาท · `helpers.ts` = `pick()` สำหรับ SearchSelect, `solidPng()` · `api.ts` = สร้างแคมเปญ/อัปโหลดสื่อผ่าน API + SQL ตรง สำหรับ test ที่ต้องเตรียมข้อมูล · หนึ่งไฟล์ต่อหน้า) |
| Smoke test เว็บ dev | `apps/web/playwright.dev.config.ts` · `apps/web/e2e-dev/smoke.spec.ts` (เปิดทุกหน้า + หน้ารายละเอียดรายการแรก · จับ JS error / console.error / 5xx / 404 ของไฟล์ประกอบ) |
| ทุก route เข้า Hono ที่ | `apps/web/src/app/api/[[...route]]/route.ts` → `src/server/app.ts` |

**ขึ้นระบบจริง:** ทำตาม `docs/DEPLOY.md` (Supabase → R2 → Vercel → evt-office → Station API → cron → ตรวจ → แอป) · ตั้งฐานข้อมูลด้วย `packages/db/scripts/setup-supabase.ts`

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
| GET | `/api/station/projects/:code/ads` | `x-api-key` (key แอป ใช้ได้ทุกโครงการ, AD-126) | โฆษณาจอในรถตามสเปก `StationAnnouncer/docs/ads-api-spec.md` (AD-125) · ส่งเฉพาะแคมเปญอนุมัติแล้ว ยังไม่จบ ลงทั้งโครงการ ไม่ตั้งเวลา/วัน/รอบต่อชั่วโมง |
| GET | `/api/station/projects/:code/media/:id?v=` | `x-api-key` | 302 ไป R2 · URL คงที่ (แอปใช้ตัดสินโหลดใหม่) · ได้เฉพาะสื่อในรายการ |
| POST | `/api/station/device/choice` | `x-api-key` + `x-device-key` | คนขับเลือกโครงการ/เส้นทาง (AD-148) · `plate_number` ไม่บังคับ = เลขทะเบียน (AD-160, ไม่ส่ง = ไม่แตะ) |
| POST | `/api/station/device/status` | `x-api-key` + `x-device-key` | สถานะรถจากแอป (AD-160): `{out_of_service?, plate_number?, changed_at?}` ส่งเฉพาะที่เปลี่ยน · รายการที่มาช้ากว่าสถานะล่าสุดไม่ย้อนสถานะ |
| POST | `/api/station/device/locations` | `x-api-key` + `x-device-key` | พิกัดดิบ (AD-175): `{points:[{at, lat, lng, accuracy_m?, speed_kmh?, bearing?, route_id?}]}` สูงสุด 500 · ซ้ำ (เครื่อง+เวลา) ข้าม · เก่าเกิน 7 วัน/ล้ำอนาคตเกิน 10 นาที/0,0 ไม่รับ · ตอบ `{accepted, rejected}` |
| GET | `/api/station/board/projects` | `x-api-key` | จอป้ายสถานี (AD-176): โครงการที่มีสายใช้งาน `[{code, name}]` |
| GET | `/api/station/board/projects/:code` | `x-api-key` | สาย `{id, name, color, stops:[stop_id ตามลำดับวิ่ง]}` + ป้าย `{id, th, en, lat, lon}` + `tracker_url` · ไม่มีโครงการ = 404 |
| GET | `/api/station/projects/:code/music` | `x-api-key` | เพลงพื้นหลัง (AD-177) ทั้ง StationAnnouncer และ StationBoard: `{project_code, tracks:[{track_id, title, mime, bytes, sha256, duration_ms, gain_db, media_url}]}` ตามลำดับ playlist · เฉพาะเพลงไม่ลบ อัปโหลดเสร็จ (sha256) ไฟล์ไม่ถูกลบ/ล้าง · `tracks: []` = ไม่มีเพลง (error = 500 ไม่ใช่ []) · ไม่มีโครงการ 404 · `x-device-id` ปิดใช้ 403 · `private, no-cache` · `media_url` = `…/music/<track_id>/file?v=<sha256 12 ตัวแรก>` · `playback` (AD-178): `{enabled, default_volume_pct, volume_set_at, hours:[{start,end}], tracks_per_set, rest_minutes}` — `enabled` = สวิตช์โครงการ และ (ทุกเครื่อง หรือ `x-device-id` อยู่ในรายการที่เลือก) · ไม่ส่ง `x-device-id` = สวิตช์โครงการอย่างเดียว · `tracks` ส่งแม้ปิด |
| GET | `/api/station/projects/:code/music/:trackId/file` | `x-api-key` | 302 ไป R2 presigned เฉพาะเพลงที่อยู่ใน playlist ปัจจุบันของโครงการ · อื่นๆ 404 |
| GET | `/api/station/board/projects/:code/buses` | `x-api-key` | ตำแหน่งล่าสุดของรถที่เปิดเส้นทาง (พิกัดไม่เก่าเกิน 3 นาที ไม่งดให้บริการ ไม่ปิดใช้) `{buses:[{bus_label, route_id, lat, lng, accuracy_m, speed_kmh, bearing, at}]}` · `bus_label` = ตัวเลขจากชื่อรถ ไม่ใช่ทะเบียน · `no-store` |
| GET | `/api/station/device/state` | `x-api-key` + `x-device-key` | แอปถามทุก 3 นาที (AD-134 · เดิม 1 นาที ลดเพื่อลด log บน Supabase 2026-12-10) · มี `plate_number`, `out_of_service` ให้แอปที่ติดตั้งใหม่เติมช่อง |
| GET/POST | `/api/admin/app-keys` | session (ผู้ดูแลระบบ) | รายการ / ออก key แอป StationAnnouncer (แสดงครั้งเดียว) · มีได้หลายอันพร้อมกัน |
| GET · POST `upload-url` · POST `/:id/complete` · PATCH/DELETE `/:id` · PUT `/:id/projects` · PUT `/playlists/:code` · GET `/:id/file` | `/api/admin/music` | session (ผู้ดูแลระบบ) | เพลงพื้นหลัง (AD-177): อัปโหลด MP3/M4A/AAC ≤ 30 MB ≤ 20 นาที (`title`, `licenseNote` บังคับ) → PUT เข้า R2 → complete พร้อม sha256 · แก้ชื่อ/สิทธิ์ · เลือกโครงการ (ใหม่ต่อท้าย) · เรียง playlist (ส่ง track id ครบทุกเพลงของโครงการ ไม่ครบ = 409) · ลบ soft (เอาออกทุก playlist + ไฟล์รอ purge-media) · `GET/PUT /settings/:code` ตั้งค่าการเล่นต่อโครงการ (AD-178) + จอในรถของโครงการ `{enabled, allDevices, installIds, defaultVolumePct, hours, tracksPerSet, restMinutes, pushVolume?}` |
| GET / PATCH | `/api/admin/app-installs[/:id]` | session (ผู้ดูแลระบบ / ผู้ดูแลโครงการ) | เครื่องที่ดึงโฆษณา (AD-127) · PATCH `{label}` ตั้งชื่อเครื่อง |
| POST | `/api/admin/app-keys/:id/revoke` | session (ผู้ดูแลระบบ) | ยกเลิก key — มีผลทันที |
| GET | `/api/admin/media` | session (ไม่รวม ad_approver) | รายการสื่อ (project_admin เห็นเฉพาะของตัวเอง) |
| POST | `/api/admin/media/upload-url` | 〃 | ตรวจสเปก D-5 → สร้างแถว media + presigned PUT |
| POST | `/api/admin/media/:id/complete` | 〃 | HeadObject ตรวจขนาดใน R2 → บันทึก sha256 → พร้อมใช้ |
| GET / DELETE | `/api/admin/media/:id/preview`, `/api/admin/media/:id` | 〃 | ดูตัวอย่าง (302) / ลบแบบ soft (สื่อที่แคมเปญใช้อยู่ลบไม่ได้) |
| GET / PUT | `/api/admin/projects`, `/:code/settings` | super_admin, project_admin | ตั้งค่าโครงการ (หมวดที่ห้าม, ต้องอนุมัติ, สัดส่วน PR) |
| GET / POST / PATCH | `/api/admin/advertisers` | super_admin, sales | ชื่อองค์กรผู้ลงโฆษณา |
| GET / POST / PUT / DELETE | `/api/admin/campaigns[/:id]` | session (ตาม `KINDS_BY_ROLE`) | แคมเปญ · แก้ได้เมื่อร่าง/ถูกปฏิเสธ · ลบได้เมื่อร่าง |
| POST | `/api/admin/campaigns/:id/transition` | ตาม `workflow.ts` | `{action, note?}` submit/withdraw/approve/reject/pause/resume/end |
| GET / POST / PATCH / DELETE | `/api/admin/campaigns/:id/creatives[/:cid]` | ผู้แก้แคมเปญได้ | สื่อต่อช่องทาง |
| GET / POST / DELETE | `/api/admin/campaigns/:id/targets[/:tid]`, `target-options` | ผู้แก้แคมเปญได้ | พื้นที่แสดง |
| GET / POST | `/api/admin/approvals`, `/:campaignId/:projectCode` | super_admin, project_admin | โครงการอนุมัติ/ปฏิเสธโฆษณา · `/media/:mediaId` ดูตัวอย่าง |
| GET / POST / PATCH | `/api/admin/devices[/:id]`, `/:id/rotate-key`, `/:id/manifest`, `/stops` | super_admin, project_admin | อุปกรณ์ + key ครั้งเดียว + ดูตัวอย่าง manifest |
| GET | `/api/admin/audit`, `/users`, `/export.csv` | super_admin, project_admin | บันทึกการใช้งาน (AD-156) · ตัวกรอง from/to/userId/actor/entity/action/projectCode/q/entityId/hideAuth · cursor · CSV ≤ 10,000 แถว (การส่งออกถูกบันทึก) |
| GET | `/api/cron/:job` | `Bearer CRON_SECRET` | `sync-refs`, `rollup-plays`, `purge` |

## 5. กติกาที่ต้องรู้

- **ข้อมูลโครงการ/สาย/ป้ายห้ามแก้ที่นี่** — แก้ใน evt-fleet-mangement แล้วรอ `sync-refs` (ไม่ลบแถว แค่ `active=false`)
- **กฎ manifest** (ทดสอบแล้ว): `project_pr` เฉพาะโครงการเจ้าของ · `network_ad` ตกถ้าหมวดถูกบล็อก หรือโครงการต้องอนุมัติแต่ยังไม่อนุมัติ · `system` ขึ้นทุกที่ · จอป้ายกรอง target ระดับสาย/ป้ายตามป้ายที่ติดตั้ง · เสียงตามสาย target ระดับป้าย = geofence (รัศมีเริ่มต้น 300 m) · creative ต้องตรงช่องทางของอุปกรณ์ · สื่อที่ยังไม่มี sha256 หรือถูกลบจะไม่ออก
- ETag ไม่รวม `generatedAt` → เปลี่ยนเฉพาะเมื่อเนื้อหาเปลี่ยน
- เวลาในวัน (`daily_start/end`) เป็นเวลาไทย · timestamp เก็บ timestamptz · รายงานรายวันตัดวันตาม Asia/Bangkok
- แก้ schema: แก้ `schema.ts` → `pnpm db:generate` → ตรวจ SQL → `pnpm db:migrate`
- PDPA: ไม่เก็บข้อมูลผู้โดยสาร หรือผู้ติดต่อของผู้ลงโฆษณา · พิกัดดิบของรถเก็บได้ตั้งแต่ 2026-12-14 (Ahanthrik ยืนยัน, AD-175) เก็บ 7 วัน · ค่า secret ใส่ Vercel แบบ Sensitive เท่านั้น
- R2: bucket private เสมอ · ห้ามใช้ `r2.dev` ใน production · bucket `evt-ad-media` อยู่ในบัญชี Cloudflare ส่วนตัว (Ahanthrik@gmail.com) ช่วง dev — ย้ายไปบัญชีองค์กรก่อน production
- CORS ของ R2: แก้ `infra/r2-cors.json` แล้ว `npx wrangler r2 bucket cors set evt-ad-media --file infra/r2-cors.json` (เพิ่มโดเมน Vercel หลัง AD-005)
- ทุก route ที่แก้ข้อมูลต้องเรียก `audit()` (ส่ง `tx` ถ้าอยู่ใน transaction) · audit ไม่เก็บ IP / อีเมลที่พิมพ์ (เก็บ sha256) / รหัสผ่าน / key
- **ก่อนเปิด PR เข้า `main` ต้องผ่าน Playwright E2E ทุกครั้ง** (ตัดสิน 2026-12-02) — hook PreToolUse ใน `.claude/settings.json` → `.claude/hooks/e2e-before-pr.mjs` รัน `pnpm --filter @evt/ad-web e2e` เองเมื่อสั่งเปิด PR (gh pr create) ที่ปลายทางเป็น main แล้วบล็อกถ้าไม่ผ่าน (~1.5 นาที) · ไม่นับข้อความในเครื่องหมายคำพูด/heredoc · อ่าน E2E_DATABASE_URL จาก env หรือตัวแปรถาวรของ Windows · CI รัน job `e2e` ซ้ำบน GitHub
- **audit (AD-155):** ส่ง `label` (ชื่อรายการ), `projectCode` (ไม่ส่ง = ผู้ดูแลโครงการไม่เห็น), `parentId` (creative → campaign, media → advertiser), `changes: diffChanges(before, after)` · ไม่ใช่คน = `actor: "system"`/`"device"` · `evt_app` เพิ่ม/อ่านได้อย่างเดียว ลบตามอายุผ่าน `purge_audit_logs()` ในงาน `purge` (login 180 วัน / อื่นๆ 2 ปี)
- **บทบาท (AD-119):** โหมด evt-office ไม่มีหน้าผู้ใช้ — บทบาทมาจากสิทธิ์ "ดู" เมนูย่อยของกลุ่ม EVT Ad Content ใน portal (`/ad-content/admin` = super_admin, `/approver` = ad_approver, `/project-admin` = project_admin, `/sales` = sales · หลายเมนูเลือกสูงสุด · admin ของ portal = super_admin) อัปเดตทุกครั้งที่ login · โครงการของผู้ดูแลโครงการกำหนดที่หน้าโครงการ (`/api/admin/projects/:code/admins`)
- **Login (AD-117):** ตั้ง `EVT_OFFICE_API_URL` = ใช้บัญชี EVT Staff Portal (ไม่มีรหัสผ่านในระบบนี้ · ต้องได้สิทธิ์ดูเมนู `/ad-content` ใน portal · admin ของ portal เป็น super_admin อัตโนมัติ · คนอื่นต้องเพิ่ม username ที่ `/users`) · ไม่ตั้ง = บัญชีอีเมลของระบบเอง (dev/test, test ส่วนใหญ่ใช้โหมดนี้)
- บัญชีที่สร้าง/รีเซ็ตโดย super_admin (และจาก `create-admin`) ใช้รหัสชั่วคราว → API หลังบ้านตอบ 403 `password_change_required` และหน้าเว็บพาไป `/account/password` จนกว่าจะเปลี่ยนรหัส · route ใหม่ที่ต้องใช้ได้ระหว่างนั้นต้องตั้ง `allowMustChangePassword`
- หน้าใหม่ในหลังบ้าน: วางใน `src/app/(admin)/` → เพิ่มใน `NAV` → เรียก `requireSection(href)` ต้นหน้า (ไม่มีสิทธิ์ = 404)

### 5.1 สิ่งที่แอปบนอุปกรณ์ (StationAnnouncer) ต้องรู้ — สเปกเต็มที่ `packages/shared/src/manifest.ts`

| เรื่อง | รายละเอียด | งานฝั่งแอป |
|---|---|---|
| ยืนยันตัวตน | header `x-device-key` — key ออกจากหน้า `/devices` (แสดงครั้งเดียว, หมุนได้) · ปิดใช้/หมุน key → 401 | AD-201 |
| manifest | `GET /api/device/manifest` + `If-None-Match` → 304 · ส่ง `x-app-version` มาด้วย (แสดงในหน้าอุปกรณ์) · ถามทุก ~15 นาที (เกิน 30 นาที = หลุด, เกิน 6 ชม. = เตือน) | AD-202 |
| ดาวน์โหลดสื่อ | `GET /api/device/media/:id` → 302 ไป R2 · ได้เฉพาะสื่อที่อยู่ใน manifest ของเครื่องนั้น (นอกนั้น 404) · ตรวจ sha256 หลังโหลด | AD-203 |
| play log | `POST /api/device/play-logs` ≤ 500/ชุด · ตอบ `{accepted, rejected: [clientLogId]}` — **rejected = ลบทิ้งได้ ไม่ต้องส่งซ้ำ** (creative ไม่มี/ไม่ใช่ของโครงการ) | AD-206 |
| ประกาศฉุกเฉิน | manifest มี `emergencies[]` (ช่องใหม่ — ไม่มีประกาศ = `[]`, ETag เดิมไม่เปลี่ยน) · FCM data `{type:"sync", reason:"emergency"\|"emergency_cancel", id}` = ให้ sync manifest ทันที (push ไม่มีข้อความ) · เสียงตามสาย: TTS ทันทีเมื่อเห็น id ใหม่ แล้วซ้ำทุก `repeatEveryMin` จน `expiresAt` | AD-207 |

## 6. TODO ที่ทิ้งไว้ในโค้ด

| ที่ | เรื่อง | งาน |
|---|---|---|
| `server/manifest.ts` | เสียงตามสาย + target ระดับสาย ยังปล่อยผ่านทั้งโครงการ | AD-501 |
| `routes/auth.ts` | การล็อก 15 นาทีต่ออีเมลอาจถูกใช้กันเจ้าของบัญชีไม่ให้ login ได้ | — |
| `server/device-status.ts` | เตือนอุปกรณ์เงียบแสดงในหน้าเว็บเท่านั้น — ยังไม่ส่งออกนอกระบบ (อีเมล/LINE รอเลือกช่องทาง) | AD-402 |

Test (`apps/web/tests/`, รันด้วย PGlite + migration จริง ไม่ต้องมี Postgres/R2): หนึ่งไฟล์ต่อเรื่อง (manifest, auth, users, projects, advertisers, media, media-spec, campaigns, creatives, targets, workflow, approvals, devices, device, reports, jobs, emergency, fcm) · หลายไฟล์ตรวจ "ผลต่อ manifest" ด้วย · R2 ใช้ stub ผ่าน `storage` · ตัวช่วยสร้าง DB อยู่ที่ `tests/helpers/db.mts` · CI (`.github/workflows/ci.yml`) รัน `check-types` + `test` ทุก push/PR

## 7. ข้อควรระวัง

- pnpm 11 มีการหน่วงแพ็กเกจที่เพิ่งออก (minimum release age) — ถ้า `pnpm install` เพิ่ม `minimumReleaseAgeExclude` ใน `pnpm-workspace.yaml` ให้ตรวจแล้ว commit
- `nodeLinker: hoisted` เหมือน evt-office (deploy Next.js บน Vercel ได้ตรงๆ)
- Vercel รับ request body ประมาณ 4.5 MB → ไฟล์สื่อต้องอัปโหลดตรงเข้า R2 เสมอ
- Supabase แผนฟรีไม่มี backup อัตโนมัติ (O-2)

## 8. ผู้เกี่ยวข้อง / รีโปที่เกี่ยวข้อง

| | |
|---|---|
| evt-fleet-mangement | ต้นทางโครงการ/สาย/ป้าย + Station API (`docs/api/station-api.md`) |
| StationAnnouncer (`C:\workspaces\StationAnnouncer`) | แอปเสียงตามสาย (Kotlin, Compose, Room, Retrofit, TTS, Firebase) — งานเฟส 2 |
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
| 2026-11-17 | Claude (กับ Ahanthrik) | เฟส 1 ครบ: AD-102 โครงการ · AD-105 ผู้ลงโฆษณา · AD-103 คลังสื่อ · AD-104 สเปกไฟล์ · AD-106 แคมเปญ · AD-107 สื่อในแคมเปญ · AD-108 พื้นที่ · AD-109 workflow (migration `0002`) · AD-110 กล่องอนุมัติ · AD-111 อุปกรณ์ · AD-112 ดูตัวอย่าง manifest · `pnpm test` 93 ข้อ + เปิดทุกหน้าบน `next dev` แล้ว 200 | ขอยืนยันการตีความ D-5 (16:9, 1280×720–1920×1080) · ทดสอบอัปโหลด R2 จริงเมื่อมี token · ต่อ AD-403 |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-403 purge-media (migration `0003`) · AD-401 รายงาน PoP + CSV · AD-402 สถานะอุปกรณ์ + เตือนหน้าแรก · AD-207 ประกาศฉุกเฉินฝั่งหลังบ้าน + FCM (migration `0004`) · `pnpm test` 110 ข้อ · หัวข้อ 5.1 สรุปสัญญากับแอป | ไม่ได้แตะ evt-station-announcer (มีงานค้างไม่ commit บน branch `feature/provided-by-footer`) · เฟส 4 ต้องตัดสินใจเชิงธุรกิจก่อน |
| 2026-11-17 | Claude (กับ Ahanthrik) | รีวิวโค้ดทั้งวัน (2 agent) แล้วแก้บั๊กที่ยืนยันได้: open redirect ด้วย `%09` ใน `?next=` · login lockout ถูกข้ามด้วยคำขอพร้อมกัน (ใช้ advisory lock) · โครงการเปิด "ต้องอนุมัติ" ทีหลังแล้วโฆษณาค้าง · สื่อของแคมเปญที่ถูกปฏิเสธถูกลบได้ · rollup ขึ้นกับ timezone ของ session · สร้างซ้ำพร้อมกันตอบ 500 → 409 · `pnpm test` 116 ข้อ | ยังไม่ได้ push (รอคำยืนยัน) · คิวที่เหลือติด infra (AD-003/005/006, token R2) / รีโปแอป / การตัดสินใจเฟส 4 |
| 2026-11-17 | Claude (กับ Ahanthrik) | push 31 commit → CI บน GitHub ผ่าน · แยก branch `dev` · แอป Android ใช้รีโป `StationAnnouncer` (ไม่ใช่ evt-station-announcer) | งานแอปเฟส 2 เริ่มที่ AD-201 ใน StationAnnouncer |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-116 theme ตาม evt-office · AD-006 sync ปรับให้ตรงสเปก StationAnnouncer (ป้ายไม่มีพิกัดไม่ล้มทั้งรอบ) · AD-117 login ด้วยบัญชี EVT Staff Portal (migration `0005`) + branch `feat/ad-content-login` ใน evt-office (ยังไม่ push) · `pnpm test` 127 ข้อ | evt-office: review/merge/deploy branch, รัน seed (เมนู EVT Ad Content), ให้สิทธิ์กลุ่ม, ตั้ง AD_CONTENT_URL · ระบบนี้: ตั้ง EVT_OFFICE_API_URL บน Vercel · ขอ Station API key แยก |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-117 ปิดแล้ว: ฝั่ง evt-office merge เข้า main (PR #3) · สร้างเมนู /ad-content ใน Supabase · ทดสอบ login จริงด้วยบัญชี portal ผ่าน (`next dev` ต่อ evt-office-api.vercel.app) | ตอน deploy: ตั้ง `EVT_OFFICE_API_URL` + `AD_CONTENT_URL` · `api.evthai.com` ยังไม่มี DNS |
| 2026-11-17 | Claude (กับ Ahanthrik) | บัญชี local ตามที่ผู้ใช้กำหนด: `admin` (super_admin) / `user` (sales) รหัส `P@ssw0rd` — `seed:dev` · โหมดบัญชีระบบเอง login ด้วยชื่อผู้ใช้หรืออีเมลได้ | — |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-118 ปุ่มดึงข้อมูลโครงการ · AD-119 เอาเมนูผู้ใช้ออก บทบาทจากเมนูย่อยใน evt-office + ผู้ดูแลโครงการที่หน้าโครงการ · evt-office branch `feat/ad-content-roles` (ยังไม่ push) · `pnpm test` 118 ข้อ | merge/deploy evt-office แล้วสร้างเมนูย่อย 4 เมนูใน Supabase + ให้สิทธิ์กลุ่ม · ใส่ Station API key ใน `apps/web/.env.local` เอง |
| 2026-11-17 | Claude (กับ Ahanthrik) | AD-120–123 จอในรถช่องเดียว (ภาพ/วิดีโอ) + เวลาแสดงรูป + เก็บไฟล์ local · AD-124 สื่ออยู่ภายใต้ผู้ลงโฆษณา (migration `0006`, คลังสื่อที่ `/advertisers/[id]`) · `pnpm test` 121 ข้อ · build ผ่าน | deploy: รัน migration 0006 แล้วกดดึงข้อมูลโครงการหนึ่งครั้งเพื่อสร้างผู้ลงโฆษณาของโครงการ |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-125 API โฆษณาสำหรับแอป StationAnnouncer `GET /api/station/projects/{code}/ads` (migration `0007`: key ต่อโครงการใน `project_settings`) · ออก key ที่หน้าโครงการ · รับสื่อแนวตั้ง 9:16 · หน้าแคมเปญเตือนเมื่อจะไม่ขึ้นจอในรถ · `pnpm test` 128 ข้อ · build ผ่าน | แอป: เพิ่มช่องตั้ง URL/key โฆษณาแยกจาก Station API แล้วปิด mock · deploy: รัน migration 0007 แล้วออก key ที่หน้าโครงการ |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-126 key แอป StationAnnouncer = key เดียวฝังในแอปตอน build ใช้ได้ทุกโครงการ (แทน key ต่อโครงการ) · migration `0008` ตาราง `app_api_keys` · ออก/ยกเลิกที่หน้าอุปกรณ์ · `pnpm test` 128 ข้อ | แอป: เพิ่ม `AD_API_BASE_URL`/`AD_API_KEY` ใน local.properties แล้วปิด mock · deploy: รัน migration 0007–0008 แล้วออก key ที่หน้าอุปกรณ์ |
| 2026-11-18 | Claude (กับ Ahanthrik) | evt-office: push `feat/ad-content-roles` (เมนูย่อยบทบาท AD-119) เข้า `dev` + เปิด PR #4 เข้า `main` (https://github.com/ahanthrik/evt-office/pull/4) | review/merge PR #4 → deploy evt-office → สร้างเมนูย่อย 4 เมนูใน Supabase + ให้สิทธิ์กลุ่ม |
| 2026-11-18 | Claude (กับ Ahanthrik) | evt-office PR #4 (เมนูบทบาท) merge แล้ว → Vercel deploy evt-office + evt-office-api สำเร็จ · StationAnnouncer: แยก URL/key โฆษณา (`AD_API_BASE_URL`/`AD_API_KEY`) เปิด PR #1 (https://github.com/ahanthrik/StationAnnouncer/pull/1) · debug+unit test ผ่าน, release ขาด key = build ไม่ผ่าน | evt-office: สร้างเมนูย่อย 4 เมนูใน Supabase + ให้สิทธิ์กลุ่ม · แอป: merge PR #1 แล้วทดสอบบนเครื่องจริง (ต้องใช้ HTTPS — แอปไม่ยอม http) |
| 2026-11-18 | Claude (กับ Ahanthrik) | StationAnnouncer PR #1 merge เข้า main แล้ว — แอปใช้ URL/key โฆษณาแยก | ใส่ `AD_API_BASE_URL`/`AD_API_KEY` + `USE_MOCK_ADS=false` ใน local.properties หลัง deploy เว็บ แล้วทดสอบบนเครื่องจริง |
| 2026-11-18 | Claude (กับ Ahanthrik) | เตรียมขึ้นระบบ: `docs/DEPLOY.md` (ขั้นตอนครบ + checklist ตรวจหลังขึ้น) · `scripts/setup-supabase.ts` ตั้งฐานข้อมูลคำสั่งเดียว รันซ้ำได้ (ทดสอบกับฐานข้อมูลเปล่า: migration 9 ไฟล์ + evt_app + หมวด 10) · `connectionOptions` ใช้ร่วมกันระหว่างแอปกับสคริปต์ · `pnpm test` 128 ข้อ | ตัดสินใจบัญชี Vercel/Supabase แล้วทำตาม DEPLOY.md ข้อ 1–8 |
| 2026-11-18 | Claude (กับ Ahanthrik) | PR #1 (`dev` → `main`, 24 commit) merge แล้ว (`e4ae4fb`) → Vercel deploy production https://evt-ad-content.vercel.app สำเร็จ (โค้ดใหม่ขึ้นแล้ว: `/api/station/...` ตอบ 401 เมื่อไม่มี key) · `/api/health` ยัง `db: error` | สร้าง Supabase + `setup-supabase.ts` · ตั้ง env ใน Vercel team `evt-dev` · CORS R2 เพิ่มโดเมน · `AD_CONTENT_URL` ใน evt-office |
| 2026-11-18 | Claude (กับ Ahanthrik) | ขึ้นระบบ: Supabase `gffwdiyrdthkrhlepxub` ตั้งครบ (setup-supabase + pg_cron 4 งาน) · R2 token + CORS โดเมน production · Station API ใช้ได้ · env ทั้งหมดอยู่นอกรีโปที่ `C:workspacessecret` | ตั้ง env ใน Vercel `evt-dev/evt-ad-content` → redeploy → ตรวจตาม DEPLOY.md ข้อ 7 · `AD_CONTENT_URL` ใน evt-office · เมนูย่อย 4 เมนู · billing alert R2 |
| 2026-11-18 | Claude (กับ Ahanthrik) | **production ใช้งานได้:** https://evt-ad-content.vercel.app · env 12 ตัวใน Vercel `evt-dev/evt-ad-content` (Production) · `/api/health` ok · sync โครงการครั้งแรก 20 โครงการ · API โฆษณาตอบ 200 / 404 / 401 ถูกต้อง | ลบ Vercel token ที่ให้ Claude ใช้ · `AD_CONTENT_URL` ใน evt-office · เมนูย่อย 4 เมนู · login ด้วยบัญชี portal แล้วออก key แอปที่หน้าอุปกรณ์ · build แอป · billing alert R2 |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-127 บันทึกเครื่องที่ขอโฆษณา (migration `0009` รันบน production แล้ว) · StationAnnouncer PR #2 (ดาวน์โหลดเฉพาะไฟล์ที่ยังไม่มี + key ไม่ติดไป R2) และ PR #3 (ส่งรหัสเครื่องแบบสุ่ม) merge แล้ว · `pnpm test` 129 ข้อ | merge release `dev` → `main` เพื่อ deploy · build แอปใหม่แล้วดูเครื่องขึ้นในหน้าอุปกรณ์ |
| 2026-11-18 | Claude (กับ Ahanthrik) | PR #2 merge (`c6018df`) → production deploy สำเร็จ · ทดสอบบน production: ขอโฆษณาพร้อม `x-device-id` → บันทึกเครื่องถูกต้อง (CU, 7 โฆษณา) แล้วลบข้อมูลทดสอบ + ยกเลิก key ชั่วคราว | build แอปจาก StationAnnouncer `main` ด้วย key production แล้วทดสอบบนเครื่องจริง |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-128 ตั้งค่าการเล่นต่อชิ้นในแคมเปญ (วินาที/ลำดับ/เปิด-ปิด/ช่วงวันที่) · AD-129 ดูตัวอย่างในหน้าแคมเปญ + หน้าตัวอย่างจอในรถต่อโครงการ · migration `0010` · `pnpm test` 131 ข้อ | รัน migration 0010 บน production → merge `dev` → `main` · AD-130 ฝั่งแอป |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-130 แอป: ลบโฆษณาจากระบบได้ + ปิดการตั้งค่าเอง (PR #4) · พบว่าช่องโฆษณาจริงในแอปเป็นแนวกว้าง ≈2.5:1 แสดงเต็มภาพ (ไม่ใช่ 9:16 ตามสเปกเดิม) → แก้กรอบตัวอย่างบนเว็บ + คำแนะนำอัปโหลด · migration `0010` รันบน production แล้ว | merge StationAnnouncer PR #4 · merge evt-ad-content `dev` → `main` |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-131 อัปเดตแอปจากเว็บ (migration `0011` รันบน production แล้ว) · AD-132 แอปอัปเดตตัวเอง (StationAnnouncer PR #7, ทดสอบครบวงจรบน emulator) · release signing key สร้างแล้วเก็บนอกรีโป · AD-133 ค้นหาโครงการ · `pnpm test` 133 ข้อ | merge StationAnnouncer PR #7 + evt-ad-content `dev` → `main` · build release แอปแล้วติดตั้งบนรถครั้งแรกด้วยมือ (เวอร์ชันก่อนหน้าเซ็นคนละ key) · ตั้ง Device Owner ที่เครื่องในรถถ้าต้องการติดตั้งเงียบ |
| 2026-11-18 | Claude (กับ Ahanthrik) | AD-134 ลงทะเบียนเครื่องผ่าน API + กำหนดโครงการ/เส้นทาง/สั่งอัพเดตโฆษณาจากหน้าอุปกรณ์ · AD-135 แอปทำตาม (PR #8) · AD-136 ประกาศฉุกเฉินเลือกเส้นทาง/เครื่อง · AD-137 แนบรูป/วิดีโอ · migrations 0012–0014 รันบน production แล้ว · `pnpm test` 136 ข้อ · หมายเหตุ: แอปบน emulator ค้าง ~20 วิตอนเปิดแบบ cold start (เป็นตั้งแต่ main) | merge evt-ad-content `dev` → `main` + StationAnnouncer PR #8 · build release ใหม่แล้วอัปโหลดที่หน้าอุปกรณ์ให้รถอัปเดตเอง · ตรวจอาการค้างตอนเปิดแอปบนเครื่องจริง |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-139 dropdown พิมพ์ค้นหาได้ทั้งเว็บ · AD-140 ค้นหาในหน้าแคมเปญ + ผู้ลงโฆษณา/คลังสื่อ · AD-141 ลบเครื่องแอปออกจากหน้าอุปกรณ์ · ไม่มี migration · `pnpm test` 137 ข้อ | merge `dev` → `main` |
| 2026-11-19 | Claude (กับ Ahanthrik) | PR #7 (AD-139..141) merge + deploy production สำเร็จ · AD-142 แอปเปิดเข้าหน้านำทางทันที (StationAnnouncer PR #9, ทดสอบบน emulator 3 กรณี) | merge StationAnnouncer PR #9 → build release ใหม่ (versionCode สูงขึ้น) แล้วอัปโหลดที่หน้าอุปกรณ์ |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-143 คนขับเลือกโครงการ/เส้นทางเองได้ — เว็บมีผลเมื่อเปลี่ยนค่า (StationAnnouncer PR #9 รวม AD-142) · ข้อความหน้าอุปกรณ์ไม่พูดถึงการล็อกแล้ว | merge StationAnnouncer PR #9 + evt-ad-content dev → main · build release ใหม่แล้วอัปโหลดที่หน้าอุปกรณ์ |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-144 เมนูประกาศ (ทั่วไป + ฉุกเฉิน 3 ระดับ + สีต่อประเภท) · AD-145 แอปแสดงในกรอบป้ายถัดไป (StationAnnouncer PR #10) · `pnpm test` 138 ข้อ · ทดสอบบน emulator ครบ | **รัน migration 0015 บน production ก่อน merge** → merge evt-ad-content + StationAnnouncer #9, #10 · เปลี่ยนชื่อเมนูใน evt-office เป็น "ประกาศ" · build release ใหม่ |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-146 ประกาศทั่วไปเล่นในรอบป้าย+โฆษณา · ฉุกเฉินทุกระดับสลับกับป้าย (เลิกเต็มจอ) · ทดสอบบน emulator | เหมือนรอบก่อน: migration 0015 บน production → merge PR #8 + StationAnnouncer #9, #10 |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-147 ฉุกเฉินมากกลับเป็นเต็มจอ (ไม่มีป้าย/โฆษณา/ปุ่มปิด) · ทดสอบบน emulator | migration 0015 บน production → merge PR #8 + StationAnnouncer #9, #10 |
| 2026-11-19 | Claude (กับ Ahanthrik) | migration `0015_announcements` รันบน production แล้ว (setup-supabase, ไม่เปลี่ยนรหัส evt_app) · ตรวจ: ตาราง announcement_styles + คอลัมน์ kind มีแล้ว · ประกาศเดิม 3 รายการ = ฉุกเฉินมาก · evt_app มีสิทธิ์ · migrations 16 ไฟล์ | merge PR #8 + StationAnnouncer #9, #10 · เปลี่ยนชื่อเมนูใน evt-office เป็น "ประกาศ" |
| 2026-11-19 | Claude (กับ Ahanthrik) | merge แล้ว: evt-ad-content PR #8 (deploy production สำเร็จ, API สีประกาศขึ้นแล้ว) · StationAnnouncer PR #9, #10 | build release APK ใหม่ (versionCode สูงกว่าเดิม) แล้วอัปโหลดที่หน้าอุปกรณ์ · เปลี่ยนชื่อเมนูใน evt-office เป็น "ประกาศ" |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-148 คนขับเลือกโครงการ/เส้นทางในแอป → ค่าบนหน้าอุปกรณ์เปลี่ยนตามทันที (ทดสอบบน emulator ทั้งสองทาง) · ไม่มี migration · `pnpm test` 139 ข้อ | merge evt-ad-content `dev` → `main` ก่อน แล้วค่อย StationAnnouncer PR (แอปเรียก endpoint ใหม่) |
| 2026-11-19 | Claude (กับ Ahanthrik) | evt-ad-content PR #9 + StationAnnouncer PR #11 (AD-148) merge แล้ว · production มี `POST /api/station/device/choice` แล้ว · build release StationAnnouncer **1.3 (versionCode 4)** จาก main `73e8612` เซ็นด้วย release key · พบว่าแอปบนเครื่องจริงไม่ลงทะเบียนเพราะ APK เดิม build ก่อน AD-135 | ติดตั้ง 1.3 บนเครื่องจริง ตรวจว่าขึ้นในหน้าอุปกรณ์ · อัปโหลด 1.3 ที่หน้าอุปกรณ์ให้รถอัปเดตเอง |
| 2026-11-19 | Claude (กับ Ahanthrik) | StationAnnouncer PR #12 (ปิด R8 — release 1.3 เปิดไม่ขึ้น) + #13 (ขยายชื่อป้าย/ชื่อเส้นทาง/ป้ายถัดไปสำหรับจอทีวีในรถ) merge แล้ว · `main` `e3582ce` = โค้ดของ release **1.3.4 (versionCode 8)** ที่ build และทดสอบแล้ว | ทดสอบ 1.3.4 บนจอจริง → อัปโหลดที่หน้าอุปกรณ์ให้รถอัปเดตเอง |
| 2026-11-19 | Claude (กับ Ahanthrik) | AD-149 ประกาศตั้งเวลา + บันทึกไว้ใช้ซ้ำ (แก้ไข/คัดลอก/ปิด-เปิด/ลบ) · migration `0016` · `pnpm test` 141 ข้อ · แอปในรถไม่ต้องแก้ | **รัน migration 0016 บน production ก่อน merge** |
| 2026-11-19 | Claude (กับ Ahanthrik) | PR #10 (AD-149) merge ก่อนรัน migration → หน้า /emergency + `device/state` ล่มบน production (ไม่มีคอลัมน์ starts_at ฯลฯ) · รัน migration `0016` แล้ว (migrations 17 ไฟล์) · ตรวจ: health ok · device/state 200 · ประกาศเดิม 8 รายการได้ starts_at = created_at | **กติกา: PR ที่มี migration ต้องรัน migration บน production ก่อน merge เสมอ** |
| 2026-11-19 | Claude (กับ Ahanthrik) | StationAnnouncer PR #14–#16 merge แล้ว (ประกาศคั่นโฆษณา · เมนูประกาศ · จอแบบ F เป็นตัวเลือกในตั้งค่า) · build release **1.4.1 (versionCode 15)** จาก main `02d0c30` ทดสอบเปิดบน emulator กับ production แล้ว | ทดสอบ 1.4.1 บนจอจริง → อัปโหลดที่หน้าอุปกรณ์ให้รถอัปเดตเอง |
| 2026-11-23 | Claude (กับ Ahanthrik) | AD-152 จอแบบ F: ช่องโฆษณาคำนวณจากความสูงที่เหลือใต้แถบบนให้เป็น 16:9 พอดี · รายการป้ายได้ความกว้างที่เหลือ (อย่างน้อย 440) · จอ 2400×1080: โฆษณาราว 1045×588 รายการป้ายราว 830 · ต่อมาลดแถบบน 264→232 และกรอบโฆษณา 16/4 → โฆษณาราว 1109×624 (ใหญ่ขึ้นราว 6%) · ทดสอบบน emulator 2400×1080 · StationAnnouncer PR #20 | merge PR #20 → build release ทดสอบบนจอจริง |
| 2026-11-23 | Claude (กับ Ahanthrik) | StationAnnouncer PR #20 (AD-152) merge แล้ว · build release **1.4.6 (versionCode 20)** จาก main `81080eb` เซ็นด้วย release key · ทดสอบเปิดบน emulator 2400×1080 แล้ว ไม่ crash | ทดสอบ 1.4.6 บนจอจริง → อัปโหลดที่หน้าอุปกรณ์ให้รถอัปเดตเอง |
| 2026-11-23 | Claude (กับ Ahanthrik) | AD-152 ต่อ: ขยับช่องโฆษณาจอแบบ F ไปทางซ้าย (เว้นขวา 96 จาก 16 หน่วย) ขนาดโฆษณาเท่าเดิม รายการป้ายแคบลง 80 · ทดสอบบน emulator 2400×1080 · StationAnnouncer PR #21 | merge PR #21 → build release 1.4.7 (versionCode 21) |
| 2026-11-23 | Claude (กับ Ahanthrik) | AD-152 ต่อ: ลดแถบบนจอแบบ F 232→200 (ป้ายถัดไป 70 · ป้ายกำกับ 26 · อังกฤษ 28 · นาฬิกา 56 · โลโก้ 72) โฆษณาบน 2400×1080 ราว 1166×656 · เพิ่มใน StationAnnouncer PR #21 | merge PR #21 → build release 1.4.7 (versionCode 21) |
| 2026-11-23 | Claude (กับ Ahanthrik) | StationAnnouncer PR #21 merge แล้ว · build release **1.4.7 (versionCode 21)** จาก main `dc9c732` เซ็นด้วย release key · ทดสอบเปิดบน emulator 2400×1080 แล้ว ไม่ crash | ทดสอบ 1.4.7 บนจอจริง (ตัวหนังสือแถบบนเล็กลง) → อัปโหลดที่หน้าอุปกรณ์ให้รถอัปเดตเอง |
| 2026-11-23 | Claude (กับ Ahanthrik) | ตกลงเริ่มนับ versionName ใหม่: **release ถัดไป = 1.0.0 (versionCode 22)** แล้ว 1.0.1 (23) ... · versionCode ต้องขึ้นต่อเสมอ ห้าม reset (Android ไม่ยอม downgrade และหน้าอุปกรณ์บังคับให้สูงกว่าทุกเลขที่เคยอัปโหลด) | build release ถัดไปด้วย `-PVERSION_NAME=1.0.0 -PVERSION_CODE=22` |
| 2026-11-24 | Claude (กับ Ahanthrik) | AD-153 ตั้งค่าสัดส่วนจอทีวี: แอปเรียก IWindowManager.setForcedDisplaySize (เหมือน `wm size`) ผ่าน hiddenapibypass 6.1 เพราะ Android 9+ บล็อก และ `wm` เรียกจากแอปไม่ได้ · ต้อง `adb shell pm grant com.evt.stationannouncer android.permission.WRITE_SECURE_SETTINGS` ครั้งเดียวต่อเครื่อง · ทดสอบ emulator: 16:9→1080x1920 · 4:3→1080x1440 · ตามเครื่อง→ล้างค่า · ภาพในรูปที่ส่งมา (ป้ายแดง "Provide by EVT") ไม่ใช่หน้าจอของ StationAnnouncer — ใน emulator มีแอป "Station Announcer Mobile" อีกตัว | ทดสอบบนมือถือจริงในรถ (บางยี่ห้ออาจบล็อก) → merge PR #22 → release 1.0.0 (versionCode 22) |
| 2026-11-24 | Claude (กับ Ahanthrik) | AD-154 ใช้จอแบบ F แบบเดียว: ลบ Header/StationCard/StopStrip และ enum ScreenLayout + ตั้งค่า · แท็บโฆษณาเหลือ "แสดงนาน" (เวลาที่ประกาศค้างในช่องโฆษณา) · BlockA ยังมี logic สลับป้าย (stationTurns) เผื่อไว้ ไม่ได้ลบ · StationAnnouncer PR #23 ต่อจาก #22 | merge #22 ก่อน แล้ว #23 → release 1.0.0 (versionCode 22) |
| 2026-11-24 | Claude (กับ Ahanthrik) | PR #22 merge เข้า main · PR #23 ถูก merge เข้า branch ของ #22 (ไม่ถึง main) → เปิด PR #24 ส่ง commit เดิมเข้า main แล้ว merge · build release **1.0.0 (versionCode 22)** จาก main `32b3a8a` เซ็นด้วย release key (เริ่มนับ versionName ใหม่) · ทดสอบบน emulator: เปิดได้ไม่ crash · สัดส่วน 16:9→1080x1920 และตามเครื่อง→ล้างค่า ใช้ได้ใน release | ทดสอบ 1.0.0 บนมือถือจริงในรถ (grant WRITE_SECURE_SETTINGS ก่อน) → อัปโหลดที่หน้าอุปกรณ์ · บทเรียน: อย่าเปิด PR ซ้อน (ฐานเป็น branch อื่น) — GitHub ไม่ย้ายฐานให้ถ้า branch ฐานไม่ถูกลบ ให้เปิดจาก main เสมอ |
| 2026-11-24 | Claude (กับ Ahanthrik) | ทดสอบ AD-153 บนมือถือจริง Samsung Galaxy A07 (SM-A076B, Android 16, จอ 720x1600) ที่ลง 1.0.0: grant WRITE_SECURE_SETTINGS ผ่าน adb แล้วเลือก 16:9 ในแอป → Override size 720x1280 ใช้ได้ (Samsung ไม่บล็อก) | ต่อทีวีดูว่าเต็มจอ → อัปโหลด 1.0.0 ที่หน้าอุปกรณ์ · มือถือในรถทุกเครื่องต้อง grant ครั้งเดียว |
| 2026-11-24 | Claude (กับ Ahanthrik) | จอแบบ F: เอาช่องว่างขวาของโฆษณาออก (96→4 เท่าบน/ล่าง) · StationAnnouncer PR #25 · ทดสอบ emulator 16:9 | merge PR #25 → release 1.0.1 (versionCode 23) |
| 2026-11-24 | Claude (กับ Ahanthrik) | แก้ตั้งค่าสัดส่วนจอให้แสดงค่าตามจอจริง (เทียบขนาดจอปัจจุบันกับขนาดแผงจอ) แทนค่าที่บันทึก — หลังลงแอปใหม่เคยโชว์ "ตามเครื่อง" ทั้งที่จอเป็น 16:9 · StationAnnouncer PR #26 · emulator ต้อง grant WRITE_SECURE_SETTINGS ใหม่ทุกครั้งที่ถอนแอป | merge PR #25 + #26 → release 1.0.1 (versionCode 23) |
| 2026-11-24 | Claude (กับ Ahanthrik) | StationAnnouncer PR #25 + #26 merge แล้ว · build release **1.0.1 (versionCode 23)** จาก main `abd24f8` เซ็นด้วย release key · ทดสอบ emulator: เปิดได้ไม่ crash · ตั้งค่าสัดส่วนเลือก 16:9 ตรงกับจอจริง | ติดตั้ง 1.0.1 บน A07 (สิทธิ์อยู่ต่อถ้าติดตั้งทับ) → ต่อทีวีดูเต็มจอ → อัปโหลดที่หน้าอุปกรณ์ |
| 2026-12-01 | Claude (กับ Ahanthrik) | AD-155–157 บันทึกการใช้งาน: migration `0017` (ผู้ทำ/โครงการ/ชื่อรายการ/รายการแม่/ค่าเดิม→ใหม่ + index + เติมค่า log เดิม + `purge_audit_logs` + revoke UPDATE/DELETE จาก evt_app) · เมนู `/audit` + ส่วนประวัติในหน้าแคมเปญ/ผู้ลงโฆษณา + การ์ด login ไม่สำเร็จ · บันทึกเครื่องลงทะเบียนเอง/cron/ส่งออก CSV · `pnpm test` 157 ข้อ · migration รันบนฐานข้อมูล local แล้ว | **รัน migration 0017 บน production (`setup-supabase.ts`) ก่อน merge** · ยืนยันอายุการเก็บกับนโยบายองค์กร |
| 2026-12-01 | Claude (กับ Ahanthrik) | AD-158 Playwright E2E: 26 test ผ่าน (login/redirect/รหัสชั่วคราว/logout, เมนูตามบทบาท 4 บทบาท, อัปโหลดสื่อ → แคมเปญ → อนุมัติ → ตัวอย่างจอในรถ, ประกาศ, บันทึกการใช้งาน) · รันซ้ำ 3 รอบไม่มีผลกระโดด · ฐานข้อมูล `evt_ad_content_e2e` บนเครื่องนี้ · job `e2e` ใน CI (Postgres container) | push แล้วดูว่า job `e2e` ผ่านบน GitHub · test ใหม่ที่แตะ UI ให้เพิ่มใน `apps/web/e2e/` |
| 2026-12-02 | Claude (กับ Ahanthrik) | Smoke test เว็บ dev (`e2e:dev`): 26 test ยิง localhost:3010 แบบอ่านอย่างเดียว ผ่าน 25 ข้าม 1 (ไม่มีอุปกรณ์แบบเก่า) · ก่อนเขียนพบเว็บ dev 3010 ล่ม (Jest worker child process exceptions) จึงเปิดใหม่ | รัน `e2e:dev` หลังแก้โค้ดเพื่อเช็กว่าทุกหน้ายังเปิดได้ |
| 2026-12-02 | Claude (กับ Ahanthrik) | AD-159 test ครบทุกหน้า: API +34 (`account`, `dev-storage`, `evt-office-client`, `r2`, `misc-routes`) รวม 191 ข้อ · E2E +40 (หนึ่งไฟล์ต่อหน้า) รวม 67 ข้อ ผ่าน 3 รอบติด · coverage เซิร์ฟเวอร์ 97.5% บรรทัด · ข้อสังเกต: URL อัปโหลด R2 เซ็นแค่ host (ไม่บังคับ Content-Type) — ขนาดไฟล์ยังตรวจด้วย HeadObject | หน้า/ฟังก์ชันใหม่ต้องเพิ่มทั้ง `tests/` (API) และ `e2e/` (UI) |
| 2026-12-02 | Claude (กับ Ahanthrik) | กติกา: ต้องผ่าน Playwright E2E ก่อนเปิด PR เข้า main — เขียนใน CLAUDE.md + hook `.claude/hooks/e2e-before-pr.mjs` · ทดสอบ: จับคำสั่ง 12 แบบถูกหมด (ปลายทางอื่น/ข้อความในเครื่องหมายคำพูด = ไม่รัน) · ไม่มี E2E_DATABASE_URL = บล็อก · รันจริง 67 passed แล้วปล่อย | เครื่องอื่นที่ใช้ Claude Code ในรีโปนี้ต้องตั้ง E2E_DATABASE_URL ไม่งั้นเปิด PR เข้า main ไม่ได้ |
| 2026-12-02 | Claude (กับ Ahanthrik) | migration `0017_audit_log_details` รันบน production แล้ว (setup-supabase, ไม่เปลี่ยนรหัส evt_app) · ตรวจ: migrations 18 ไฟล์ · คอลัมน์/ index ใหม่ครบ · `purge_audit_logs` security definer · evt_app เหลือ INSERT/SELECT บน audit_logs + execute ฟังก์ชันลบ · log เดิมได้ actor/โครงการ · `/api/health` ok | merge PR `dev` → `main` |
| 2026-12-02 | Claude (กับ Ahanthrik) | PR #11 (AD-155..159) เปิดแล้ว · job `e2e` บน GitHub ผ่านครั้งแรกหลังแก้ 2 เรื่อง: (1) Playwright รอ `/api/health` ที่ตอบ 503 เพราะฐานข้อมูล E2E ยังไม่ถูกสร้าง → รอ `/login` แทน (2) ตอนปิด next dev บน Linux ค้าง → `gracefulShutdown: SIGINT` · CI: check 5.5 นาที, e2e 4.7 นาที | merge PR #11 (migration 0017 รันบน production แล้ว) |
| 2026-12-02 | Claude (กับ Ahanthrik) | PR #11 merge แล้ว (`a664cb0`) → Vercel deploy production สำเร็จ · ตรวจ: `/api/health` ok · `/api/admin/audit` มีแล้ว (401 เมื่อไม่ login) · `/audit` พาไป login | ผู้ใช้ login ด้วยบัญชี portal แล้วเปิดเมนู "บันทึกการใช้งาน" ดูข้อมูลเดิม · พิจารณาตั้ง branch protection ให้ต้องผ่าน job `e2e` |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-160 ข้อมูลรถ (branch `feat/vehicle-info`): migration `0018` (`app_installs.plate_number`, `chassis_number`, `out_of_service`, `service_changed_at`) · `device/choice` รับเลขทะเบียน · `device/status` ใหม่ (งดให้บริการ/เลขทะเบียน) · `device/state` ส่งกลับ · หน้าอุปกรณ์แสดงเลขทะเบียน + ป้ายงดให้บริการ + ช่องเลข Chassis · audit ทุกการเปลี่ยน · `pnpm test` 201 · E2E 68 | **รัน migration 0018 บน production ก่อน merge** · AD-161 ฝั่งแอปใน StationAnnouncer |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-161 แอป (StationAnnouncer `feat/vehicle-info` `3144b33`): ช่องเลขทะเบียนในตั้งค่า · ส่งพร้อมเส้นทาง + `device/status` · ปุ่มงด/กลับมาให้บริการรายงานเว็บ · ออฟไลน์เก็บไว้ส่งทีหลัง · ทดสอบบน emulator กับเว็บ local: ทุกกรณีถึงเว็บและมีบันทึกการใช้งาน (ผู้ทำ = เครื่องในรถ) · `MockAdsTest` 2 ข้อล้มอยู่แล้วตั้งแต่ main (ไม่เกี่ยวกับงานนี้) | ลำดับ: รัน migration 0018 บน production → merge เว็บ → merge แอป → build release ใหม่ |
| 2026-12-08 | Claude (กับ Ahanthrik) | migration `0018` รันบน production แล้ว (migrations 19) · PR #12 (AD-160) merge `bd69a69` → deploy production สำเร็จ · build StationAnnouncer release **1.0.4 (versionCode 27)** จาก `feat/vehicle-info` `3144b33` (มีทุกอย่างของ main ถึง PR #29) เซ็น release key · ติดตั้งทับบนมือถือทดสอบ (SM-A076B) แล้ว: แอปเปิดได้ รายงาน 1.0.4 ให้ production · หมายเหตุ: บน production มี 1.0.3 (26) อยู่แล้ว จึงใช้ 27 · รถส่วนใหญ่ยังเป็น 1.0.2 | merge StationAnnouncer `feat/vehicle-info` เข้า main · ถ้าจะให้รถทุกคันได้: อัปโหลด 1.0.4 ที่หน้าอุปกรณ์ → อัปเดตแอป |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-162 หน้าอุปกรณ์: รายการเครื่องในรถเป็นตาราง (branch `feat/devices-table`) · รวมสถานะกับตำแหน่งล่าสุดเป็นคอลัมน์เดียว ป้ายสถานะ ใช้งานอยู่/เงียบ/งดให้บริการ/ปิดใช้ · พอดีจอ 1366 px · ไม่มี migration · `pnpm test` 201 · E2E 68 | merge เข้า dev → PR main |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-163 + AD-164 (branch `feat/play-logs-devices`): ประวัติการเล่นโฆษณาของแอป — migration `0019` (`app_play_logs`, `app_play_daily`) · `POST /api/station/device/play-logs` · rollup/purge · รายงาน PoP รวมเครื่องในรถ (ชื่อ · ทะเบียน, เครื่องที่ลบแล้วยังนับ) · หน้าอุปกรณ์: ปุ่มแก้ไข → popup ชื่อเครื่อง/Chassis + ตัวกรอง 5 แบบ · test API ใหม่ 8 ข้อ · E2E devices+reports 18 ผ่าน · แอป (StationAnnouncer `feat/play-logs`, AD-206) ทดสอบบน emulator กับเว็บ local: เล่นโฆษณา 5 ครั้ง → ถึงเว็บภายใน 1 นาที → rollup → รายงานแสดง | **รัน migration 0019 บน production ก่อน merge** · merge เว็บก่อนแอป (แอปเก่ากว่านี้ไม่ส่ง log · แอปใหม่ส่งไปเว็บเก่าได้ 404 แล้วเก็บไว้ส่งใหม่) |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-165 รายงานแยกตามผู้ลงโฆษณา (branch เดิม `feat/play-logs-devices`): หน้ารายงาน "แยกตาม → ผู้ลงโฆษณา" = ผู้ลงโฆษณา → โฆษณาแต่ละชิ้น → แยกโครงการ พร้อมเล่น/เล่นจบ/นาที/อุปกรณ์ · CSV ลงถึงระดับโครงการ · ไม่มี migration · `pnpm test` ผ่าน · E2E reports 9 ผ่าน | เหมือนรายการก่อนหน้า: รัน migration 0019 บน production ก่อน merge |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-166 หน้าอุปกรณ์จัดเรียงได้ (กดหัวตาราง / "เรียงตาม" + กลับด้าน) · E2E devices 16 ผ่าน · ประเมินขนาด log ดิบ: ~1.6 MB ต่อคันต่อวัน (เล่น ~5.7 ครั้ง/นาที × 16 ชม. × ~300 B/แถว) · production ตอนนี้ 13 MB, 24 เครื่อง | ตัดสินอายุ log ดิบ (ตอนนี้ 90 วัน = ~2.9 GB ที่ 20 คัน) ตามแพ็กเกจ Supabase |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-167 ระยะเก็บ log สำหรับ Supabase Free: log ดิบ 7 วัน (เดิม 90) · แอปส่งย้อนหลังได้ 5 วัน (เดิม 30) · rollup สรุปใหม่ 6 วันล่าสุดทุกชั่วโมงด้วย index `started_at` · ตัด index `received_at` แล้วสร้าง migration `0019` ใหม่ (ฐานข้อมูล local ปรับ hash/เวลาใน `drizzle.__drizzle_migrations` ให้ตรงแล้ว) · `pnpm test` 210 ผ่าน · ประเมิน 20 คัน ≈ 225 MB | ถ้าย้ายไป Supabase Pro: แก้ `play-retention.ts` เป็น 30/25 วัน |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-168 แบตเตอรี่โทรศัพท์ (เว็บ `feat/play-logs-devices` + แอป `feat/play-logs`): migration `0020` · `device/state` รับ `x-battery-pct`/`x-battery-charging` · หน้าอุปกรณ์แสดงแบต + เตือนต่ำ + เรียงตามแบต · ทดสอบ emulator ตั้งแบต 17% ไม่ชาร์จ → ถึงเว็บและขึ้นแดง · API vehicle-info 12 ผ่าน · E2E devices 16 ผ่าน · unit แอป 17 ผ่าน · ไม่ส่ง GPS | **รัน migration 0019 + 0020 บน production ก่อน merge** |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-169 อัปเดตแอปจากเว็บ (เว็บ `feat/play-logs-devices` + แอป `feat/play-logs`): ต้นเหตุที่รถค้าง 1.0.2 = แอปติดตั้งเองได้เฉพาะ Device Owner และแถบติดตั้งอยู่หลังจอนำทาง (17 เครื่องที่ได้ 1.0.4 ผู้ใช้ไปกดเอง) · แก้: ลองติดตั้งเองทุกเครื่อง + permission `UPDATE_PACKAGES_WITHOUT_USER_ACTION` · ไม่เด้งถามระหว่างเปิดเส้นทาง → ปุ่มติดตั้งในปุ่มคนขับ · รายงานสถานะให้เว็บ · ปุ่ม "สั่งอัปเดตแอป" · migration `0021` · ทดสอบ emulator ครบวง: ครั้งแรกต้องกด (อนุญาตติดตั้งแอปที่ไม่รู้จัก + ยืนยัน) · ครั้งถัดไป Android ไม่ถาม แต่ Play Protect ขึ้น "App scan recommended" กับ APK ที่ไม่เคยเห็น — ต้องตัดสินว่าจะปิดการสแกนของ Play Protect บนเครื่องในรถหรือไม่ · API 219 ผ่าน · E2E devices 16 ผ่าน | **รัน migration 0019–0021 บน production ก่อน merge** · build 1.0.5 (28) หลัง merge แล้วไปกดติดตั้งครั้งเดียวทุกเครื่อง (1.0.4 ยังไม่มี permission) |
| 2026-12-08 | Claude (กับ Ahanthrik) | AD-170 ประวัติแบตเตอรี่ + วิเคราะห์ (เว็บ `feat/play-logs-devices` + แอป `feat/play-logs`): migration `0022` · บันทึกจาก `device/state` ทุก ~5 นาที พร้อมแหล่งไฟ/อุณหภูมิ/เปิดเส้นทาง/dongle · สรุปรายวันในงาน rollup-plays · หน้าอุปกรณ์ "วิเคราะห์แบตเตอรี่" + ข้อสังเกต + CSV · ทดสอบ emulator: ตั้งแบต 58% เสียบ USB → บันทึกถึงเว็บครบทุกช่อง · API 225 ผ่าน · E2E devices 17 ผ่าน | รัน migration 0019–0022 บน production ก่อน merge · ประเมินพื้นที่รวม (log โฆษณา 7 วัน + แบต 30 วัน) ≈ 245 MB ที่ 20 คัน |
| 2026-12-10 | Claude (กับ Ahanthrik) | ลด log บน Supabase: แอป StationAnnouncer ถาม `device/state` ทุก 3 นาที (เดิม 1 นาที · แอป `feat/link-poll-3min` commit `b360ca3`) — ประกาศฉุกเฉินขึ้นจอช้าสุด 3 นาที (ยังไม่มี push) · ประวัติแบตได้ทุก ~6 นาที · สถานะออนไลน์บนเว็บไม่กระทบ (ONLINE_MINUTES = 30) · มีผลเมื่อแอปเวอร์ชันใหม่ลงเครื่อง |
| 2026-12-11 | Claude (กับ Ahanthrik) | AD-171 กราฟแบตรายเครื่อง (branch `feat/battery-chart`): กดรูปแบตในตารางอุปกรณ์ → popup กราฟ 24 ชม./7 วัน/30 วัน จาก `app_battery_logs` · ไม่มี migration · `pnpm test` 226 ผ่าน · E2E devices 17 ผ่าน · หมายเหตุ local: dev server เคยวน reload หน้า login (HMR) แก้ด้วยการลบ `apps/web/.next/dev` แล้ว start ใหม่ · ใส่ประวัติแบตจำลอง 30 วันให้ emulator ใน DB local เพื่อดูกราฟ | merge เข้า dev → PR main (ไม่ต้องรัน migration) |
| 2026-12-11 | Claude (กับ Ahanthrik) | AD-171 ต่อ: เส้นกราฟแบต 4 สี (ฟ้า เสียบสาย+ต่อจอ · เขียว เสียบสาย · ส้ม ต่อจอ · เหลือง ไม่ทั้งสอง · เทา ไม่ทราบ) · `battery-history` ส่ง `dongle` · คำว่า dongle บนหน้าเว็บ/CSV เป็น "ต่อจอ" · AD-172 เมนูย่อยอุปกรณ์: เครื่องในรถ / วิเคราะห์แบตเตอรี่ (`/devices/battery`) · `pnpm test` 226 · E2E devices+roles+home 29 ผ่าน · local: dev server ไม่รับไฟล์ที่แก้ ต้องลบ `.next/dev` แล้ว start ใหม่ | push dev → PR #15 อัปเดตเอง (ไม่มี migration) |
| 2026-12-11 | Claude (กับ Ahanthrik) | AD-173 วิเคราะห์แบตเจาะลึก (หน้า `/devices/battery`): การ์ด ภาพรวม → เครื่องที่ควรตรวจ → อะไรทำให้แบตลด → ตารางต่อเครื่อง (กดชื่อเปิดกราฟ) · ความเร็วชาร์จนับเฉพาะช่วงเสียบไฟที่แบตไม่ลด · "แบตลดเร็ว" ต้องมี ≥ 3 เครื่องให้เทียบ · `pnpm test` 228 · E2E devices+roles 25 ผ่าน | ต่อได้: เพิ่ม `route_id` ใน log แบตเพื่อแยกตามเส้นทาง · บันทึกเวอร์ชันแอปใน log เพื่อวัดผลหลังอัปเดต |
| 2026-12-11 | Claude (กับ Ahanthrik) | AD-174 log แบตเก็บ `route_id` + `app_version` (migration `0023`, รันบน DB local แล้ว) · หน้าวิเคราะห์แบต "อะไรทำให้แบตลด" เพิ่มกลุ่มเส้นทาง/เวอร์ชันแอป · `pnpm test` 229 · E2E devices 17 ผ่าน | **รัน migration 0023 บน production ก่อน merge PR #15** · ข้อมูลแยกเส้นทาง/เวอร์ชันเริ่มนับหลัง deploy |
| 2026-12-14 | Claude (กับ Ahanthrik) | AD-175 พิกัดดิบ (เว็บ `feat/gps-logs` + แอป `feat/gps-logs` จาก `feat/link-poll-3min`): migration `0024` (รันบน DB local แล้ว) · ทดสอบ emulator กับเว็บ local: พิกัดทุก 30 วินาที ค้างในเครื่องตอนเว็บล่มแล้วส่งตามครบ 13 จุด · ตำแหน่งล่าสุดขึ้นหน้าอุปกรณ์ · `pnpm test` 236 · E2E devices 17 · unit แอป LocationLogTest 5 | **รัน migration 0024 บน production ก่อน merge** · merge เว็บก่อนแอป (แอปส่งไปเว็บเก่าได้ 404 แล้วเก็บไว้ส่งใหม่) · ลิงก์ "แผนที่" เปิด Google Maps เมื่อผู้ใช้กดเท่านั้น |
| 2026-12-21 | Claude (กับ Ahanthrik) | AD-177 เพลงพื้นหลัง (ฝั่งเว็บ บน `feat/gps-logs` ยังไม่ commit): migration `0025_music_tracks` (`music_tracks`, `music_track_projects` — รันบน DB local แล้ว) · `GET /api/station/projects/:code/music` + `/music/:trackId/file` ตามสัญญาที่ให้ทีมแอป · หน้า `/music` (ผู้ดูแลระบบเท่านั้น) อัปโหลด/ฟัง/แก้/เลือกโครงการ/เรียง/ลบ · ไฟล์เพลงไม่ขึ้นในคลังสื่อผู้ลงโฆษณา · `mediaInUse` กัน purge-media ลบไฟล์ของเพลงที่ยังไม่ลบ · `pnpm test` 250 · E2E ทั้งชุด 78 ผ่าน | **รัน migration 0025 บน production ก่อน merge** · ไฟล์เสียงของโฆษณายังปิด (AD-122) · `gain_db` ยังเป็น null เสมอ (ยังไม่มีการวัดความดัง — AD-502) · แอปทั้งสองตัวทำตามสัญญาเดียวกัน |
| 2026-12-22 | Claude (กับ Ahanthrik) | AD-177 ต่อ: ลากไฟล์เพลง (audio/*) ใส่คลังสื่อผู้ลงโฆษณา → ข้อความ "ไฟล์เพลงอัปโหลดที่นี่ไม่ได้ … อัปโหลดที่เมนู เพลง" (ผู้ดูแลระบบได้ลิงก์ `/music`) แทน "ไม่รองรับไฟล์ชนิด audio/mpeg" · ไม่มี migration · production ยังไม่มีเพลง และรถยังเป็นแอป 1.0.5 (ไม่มีเพลง) | ออก StationAnnouncer เวอร์ชันใหม่ให้รถเล่นเพลงได้ |
| 2026-12-22 | Claude (กับ Ahanthrik) | AD-178 ตั้งค่าการเล่นเพลงต่อโครงการ (branch `feat/music-settings` ยังไม่ commit): migration `0026_music_settings` (`music_project_settings`, `music_project_devices` — รันบน DB local แล้ว) · `GET /api/station/projects/:code/music` เพิ่ม `playback {enabled, default_volume_pct, volume_set_at, hours, tracks_per_set, rest_minutes}` — `enabled` คิดต่อเครื่องจาก `x-device-id` (ไม่ส่ง = จอป้าย ตามสวิตช์โครงการ) · ไม่มีแถวตั้งค่า = เปิด ทุกเครื่อง 50 % ทั้งวัน ต่อเนื่อง · `volume_set_at` เปลี่ยนเมื่อระดับเสียงเปลี่ยนหรือติ๊กส่งซ้ำเท่านั้น · หลังบ้าน `GET/PUT /api/admin/music/settings/:code` (ผู้ดูแลระบบ, audit `music_settings`) · ตรวจค่าร่วมเว็บ/API `musicPlaybackProblems` ใน `packages/shared/src/music-playback.ts` · หน้า `/music` ส่วน "ตั้งค่าการเล่นเพลงในแต่ละโครงการ" · `pnpm test` 255 · E2E ทั้งชุด 79 ผ่าน | **รัน migration 0026 บน production ก่อน merge** · มีผลที่เครื่องตอน sync เพลงครั้งถัดไป · แอปเวอร์ชันที่ยังไม่รู้จัก `playback` เล่นแบบเดิม (ไม่สนการตั้งค่า) |
