# EVT Ad Content — Hand-off

สำหรับคนที่รับงานต่อ · อ่านไฟล์นี้ก่อน แล้วหยิบงานจาก [`TASK-QUEUE.md`](TASK-QUEUE.md) · บันทึกความคืบหน้าท้ายไฟล์ทุกครั้งที่ส่งงานต่อ

## 1. สถานะ ณ 2026-11-17

- มีโครงรีโปครบ: schema 20 ตาราง + migration `packages/db/drizzle/0000_init.sql`, API อุปกรณ์, API อัปโหลดสื่อ, cron, ตรรกะ manifest
- ผ่าน `pnpm check-types` และ `next build` แล้ว · ตรรกะ manifest ผ่าน smoke test (หัวข้อ 6)
- Git: remote `origin` = https://github.com/ahanthrik/evt-ad-content (branch `main`) — push แล้ว
- **ยังไม่มี:** Supabase/Vercel/R2 จริง, หน้า login และหน้าหลังบ้าน (มีหน้าแรกชั่วคราว) — เริ่มที่ AD-003 / AD-004

## 2. เริ่มต้นบนเครื่อง

```powershell
cd C:\workspaces\evt-ad-content
pnpm install
copy apps\web\.env.example apps\web\.env.local   # แก้ค่าให้ครบ (ห้าม commit)
pnpm db:migrate                                   # ใช้ MIGRATION_DATABASE_URL (Session pooler 5432)
pnpm dev                                          # http://localhost:3010 · API ที่ /api/health
pnpm check-types
pnpm --filter @evt/ad-web smoke:manifest        # ตรวจกฎ manifest ด้วย PGlite
```

ตั้งค่า Supabase ครั้งแรก: SQL Editor → `packages/db/scripts/supabase-setup.sql` (แก้รหัสผ่าน `evt_app` ก่อน) → `seed.sql` → (ถ้าไม่ใช้ Vercel Cron) `cron.sql`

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
| session หลังบ้าน | `apps/web/src/server/auth.ts` |
| R2 presigned URL | `apps/web/src/server/r2.ts` |
| ทุก route เข้า Hono ที่ | `apps/web/src/app/api/[[...route]]/route.ts` → `src/server/app.ts` |

## 4. API ที่มีแล้ว

| Method | Path | ยืนยันตัวตน | หน้าที่ |
|---|---|---|---|
| GET | `/api/health` | — | ตรวจ DB |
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
- R2: bucket private เสมอ · ห้ามใช้ `r2.dev` ใน production

## 6. TODO ที่ทิ้งไว้ในโค้ด

| ที่ | เรื่อง | งาน |
|---|---|---|
| `routes/device.ts` | ตรวจว่าสื่อที่ขอโหลดอยู่ใน manifest ของอุปกรณ์ | AD-113 |
| `routes/device.ts` | creative ที่ไม่มีอยู่ทำให้ทั้งชุด log fail (FK) | AD-114 |
| `routes/admin-media.ts` | HeadObject ตรวจขนาดจริงใน R2 ก่อนเปิดใช้ | AD-103 |
| `server/manifest.ts` | เสียงตามสาย + target ระดับสาย ยังปล่อยผ่านทั้งโครงการ | AD-501 |

Smoke test ที่ใช้ตรวจ `buildManifest` (รันด้วย PGlite ไม่ต้องมี Postgres): สร้างแคมเปญ 8 แบบ (PR ถูก/ผิดโครงการ, หมวดถูกบล็อก, อนุมัติแล้ว/ยัง, ป้ายอื่น, system, ช่องทางเสียงอย่างเดียว) — จอป้ายที่ป้าย 101 ได้ `ระบบ/p1, PR จุฬา/p3, อาหาร อนุมัติ/p4` และเรียกซ้ำได้ ETag เดิม · นำไปทำเป็น test จริงใน AD-115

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
