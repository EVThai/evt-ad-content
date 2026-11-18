# EVT Ad Content — คิวงาน

หยิบงานจากบนลงล่างในแต่ละเฟส · ก่อนเริ่มเปลี่ยนสถานะเป็น **กำลังทำ** · เสร็จแล้วใส่วันที่และ commit ในคอลัมน์หมายเหตุ
สถานะ: **รอเริ่ม** · **กำลังทำ** · **รอตัดสินใจ** · **เสร็จ** · **พัก**
ขนาด: S ≤ 0.5 วัน · M 1–2 วัน · L 3–5 วัน

อัปเดตล่าสุด: 2026-11-17

## เฟส 0 — Foundation (เป้าหมาย 28 พ.ย. 2026)

| # | งาน | ขนาด | ขึ้นกับ | สถานะ | หมายเหตุ |
|---|---|---|---|---|---|
| AD-001 | Scaffold monorepo, schema, migration `0000_init`, API อุปกรณ์/อัปโหลด/cron, ตรรกะ manifest | L | — | เสร็จ | 2026-11-17 · type-check + `next build` ผ่าน · smoke test manifest ผ่าน (ดู HANDOFF) |
| AD-002 | `git init` + push ขึ้น remote | S | AD-001 | เสร็จ | 2026-11-17 · remote `origin` = github.com/ahanthrik/evt-ad-content · merge commit README ของ GitHub (`dca3de5`) ด้วย `--allow-unrelated-histories` (ใช้ README ของ local) → push `main` แล้ว |
| AD-003 | สร้าง Supabase project (Singapore, ปิด Data API/RLS อัตโนมัติ) → migrate → `scripts/supabase-setup.sql` → `seed.sql` | S | AD-002 | รอเริ่ม | ทำตาม evt-office `docs/VERCEL-SUPABASE.md` |
| AD-004 | สร้าง R2 bucket `evt-ad-media` (private, location hint APAC) + API token เฉพาะ bucket + CORS ให้โดเมนหลังบ้าน | S | — | กำลังทำ | ตั้ง billing alert (O-5) · 2026-11-17 wrangler login บัญชีส่วนตัว Ahanthrik@gmail.com (ตกลงใช้ช่วง dev — ต้องย้ายไปบัญชีองค์กรก่อน production) · สร้าง bucket แล้ว (private, APAC, Standard, ปิด r2.dev) + CORS จาก `infra/r2-cors.json` (ตอนนี้ localhost:3010 — เพิ่มโดเมนหลัง AD-005) · **เหลือ:** R2 API token เฉพาะ bucket + billing alert (ทำใน dashboard) |
| AD-005 | สร้าง Vercel project (Root `apps/web`, region `sin1`) + env ตาม `.env.example` | S | AD-003, AD-004 | รอเริ่ม | ตรวจ `/api/health` |
| AD-006 | ขอ Station API key สำหรับระบบนี้ + ตั้ง cron (`scripts/cron.sql` หรือ Vercel Cron) → รัน `sync-refs` ครั้งแรก | S | AD-005 | กำลังทำ | ใช้ key แยกจากแอปเสียงตามสาย · 2026-11-17 ปรับสเปกให้ตรงกับ StationAnnouncer (ป้ายไม่มีพิกัด = ข้าม ไม่ล้มทั้งรอบ) + ลอง sync บนเครื่อง dev ด้วย base URL/key ของแอป |
| AD-007 | Login/logout หลังบ้าน (bcrypt + cookie `evt_ad_session` httpOnly, Secure, SameSite=Lax) + สคริปต์สร้าง super_admin คนแรก | M | AD-003 | เสร็จ | 2026-11-17 · `/api/auth/login`, `/logout`, `/me` + หน้า `/login` + `pnpm --filter @evt/ad-db create-admin` · session 12 ชม. · test ใน `tests/auth.test.mts` · ยังไม่ได้ทดสอบกับ Supabase จริง (รอ AD-003) |
| AD-008 | Layout หลังบ้าน + เมนู + ป้องกันหน้า (redirect ไป login) | M | AD-007 | เสร็จ | 2026-11-17 · `(admin)/layout.tsx` + เมนูตาม role (`nav.ts`) + `proxy.ts` redirect ไป `/login?next=` · หน้าเมนูเป็น placeholder บอกเลขงาน · ทดสอบกับ `next dev` + PGlite แล้ว |
| AD-009 | Audit log helper (เขียน `audit_logs` ทุกการแก้แคมเปญ/อนุมัติ/อุปกรณ์) | S | AD-007 | เสร็จ | 2026-11-17 · `server/audit.ts` (`audit()`, `countRecent()`) · ใช้แล้วกับ login/logout + อัปโหลดสื่อ · login ผิด 5 ครั้ง/15 นาที/อีเมล → 429 · ไม่เก็บ IP/อีเมลที่พิมพ์ (เก็บ sha256) · route แคมเปญ/อุปกรณ์ต้องเรียก `audit()` เมื่อสร้างใน AD-106/111 |

## เฟส 1 — MVP หลังบ้าน (เป้าหมาย 19 ธ.ค. 2026)

| # | งาน | ขนาด | ขึ้นกับ | สถานะ | หมายเหตุ |
|---|---|---|---|---|---|
| AD-101 | จัดการผู้ใช้ + ผูก project_admin กับโครงการ | M | AD-008 | เสร็จ | 2026-11-17 · หน้า `/users` + API `/api/admin/users` (สร้าง/แก้ role-โครงการ/เปิดปิด/รีเซ็ตรหัส) · role `ad_approver` (D-8) + `must_change_password` (migration `0001`) · หน้า `/account/password` + บังคับเปลี่ยนรหัสชั่วคราว · `tests/users.test.mts` 13 ข้อ |
| AD-102 | หน้าโครงการ (อ่านจาก `project_refs`) + ตั้งค่า: หมวดที่ห้าม, ต้องอนุมัติโฆษณา, สัดส่วนคอนเทนต์โครงการ | M | AD-101 | เสร็จ | 2026-11-17 · หน้า `/projects` + `PUT /api/admin/projects/:code/settings` · project_admin แก้เฉพาะโครงการที่ดูแล · audit บอกสิ่งที่เปลี่ยน · `tests/projects.test.mts` (รวมผลต่อ manifest) |
| AD-103 | คลังสื่อ: อัปโหลดตรงเข้า R2 (presigned PUT) + คำนวณ sha256 ใน browser + `complete` | L | AD-008 | เสร็จ | 2026-11-17 · หน้า `/media`: อ่านความยาว/ความละเอียด + sha256 ใน browser → PUT ตรงเข้า R2 (มี progress) → `complete` ตรวจขนาดจริงด้วย HeadObject · ดูตัวอย่าง/ลบ (ลบสื่อที่แคมเปญใช้อยู่ไม่ได้) · `tests/media.test.mts` (stub R2) · **ยังไม่ได้ลองกับ R2 จริง — รอ API token (AD-004)** |
| AD-104 | ตรวจสเปกไฟล์ใน browser (ความยาว/ความละเอียดจาก `<video>`/`<audio>` metadata) | M | AD-103, D-5 | เสร็จ | 2026-11-17 · สเปกที่ `packages/shared/src/media-spec.ts` ตรวจทั้ง browser และ API (`spec_mismatch`) · ตีความ D-5: วิดีโอ/เสียง ≤ 30 s · วิดีโอ/ภาพแนวนอน 16:9 ระหว่าง 1280×720 – 1920×1080 · อ่าน metadata ไม่ได้ = ไม่รับ (ให้ใช้ H.264) — **ขอยืนยันช่วงความละเอียด** · `tests/media-spec.test.mts` |
| AD-105 | ผู้ลงโฆษณา (ชื่อองค์กรเท่านั้น) | S | AD-008 | เสร็จ | 2026-11-17 · หน้า `/advertisers` + `/api/admin/advertisers` · ชื่อองค์กรเท่านั้น (PDPA) · ชื่อซ้ำไม่ได้ · ปิดใช้แทนลบ · `tests/advertisers.test.mts` |
| AD-106 | แคมเปญ CRUD: ประเภท, หมวด, ช่วงวันที่, ช่วงเวลา/วันในสัปดาห์, จำกัดรอบต่อชั่วโมง | L | AD-102, AD-105 | เสร็จ | 2026-11-17 · `/campaigns`, `/campaigns/new`, `/campaigns/[id]` + `/api/admin/campaigns` · สร้างเป็นร่าง · แก้ได้เฉพาะร่าง/ถูกปฏิเสธ · ลบได้เฉพาะร่าง · sales = โฆษณา, project_admin = PR โครงการตัวเอง, super_admin = ทุกประเภท, ad_approver = ดูอย่างเดียว · วันที่เลือกเป็นวันตามเวลาไทย · `tests/campaigns.test.mts` |
| AD-107 | Creative ต่อช่องทาง (announcer_audio / announcer_screen / smart_sign) + ข้อความวิ่ง | M | AD-103, AD-106 | เสร็จ | 2026-11-17 · ส่วน "สื่อที่เล่น" ในหน้าแคมเปญ + `/api/admin/campaigns/:id/creatives` · ชนิดสื่อตามช่องทาง (`CHANNEL_MEDIA_KINDS`) · สื่อต้องพร้อม · ปิดใช้/ลบ (ลบชิ้นที่เคยเล่นไม่ได้) · `tests/creatives.test.mts` |
| AD-108 | Target: โครงการ → สาย → ป้าย → อุปกรณ์ (เลือกจาก refs) | M | AD-106 | เสร็จ | 2026-11-17 · ส่วน "พื้นที่แสดง" ในหน้าแคมเปญ + `/api/admin/campaigns/:id/targets`, `target-options` · ขอบเขตต้องอยู่ในโครงการของแถว · PR ลงได้เฉพาะโครงการเจ้าของ · `tests/targets.test.mts` (รวมผลต่อ manifest) |
| AD-109 | Workflow สถานะ draft → review → approved / rejected, paused, ended | M | AD-106, D-8 | เสร็จ | 2026-11-17 · `server/workflow.ts` (ตารางเปลี่ยนสถานะ) + `POST /api/admin/campaigns/:id/transition` + ปุ่มในหน้าแคมเปญ · ผู้อนุมัติ = ad_approver/super_admin (D-8) · ส่งขออนุมัติต้องมีพื้นที่+สื่อ · ปฏิเสธต้องมีเหตุผล (`review_note`, migration `0002`) · อนุมัติ network_ad → สร้างรายการรอโครงการที่ต้องอนุมัติ · `tests/workflow.test.mts` |
| AD-110 | กล่องอนุมัติของ project_admin (โฆษณา network_ad ที่ target โครงการตัวเอง) | M | AD-109, D-4 | เสร็จ | 2026-11-17 · หน้า `/approvals` + `/api/admin/approvals` · project_admin เห็น/ตัดสินเฉพาะโครงการตัวเอง · ดูตัวอย่างสื่อของแคมเปญที่รอได้ · ปฏิเสธต้องมีเหตุผล · ถอนการอนุมัติได้ระหว่างแคมเปญเล่นอยู่ · `tests/approvals.test.mts` (รวมผลต่อ manifest) |
| AD-111 | ลงทะเบียนอุปกรณ์ + ออก device key (แสดงครั้งเดียว) + หมุน key | M | AD-102 | เสร็จ | 2026-11-17 · หน้า `/devices` + `/api/admin/devices` · device key 32 byte แสดงครั้งเดียว (DB เก็บ sha256) · หมุน key = key เดิมใช้ไม่ได้ทันที · จอป้ายต้องมีป้ายในโครงการ · ปิดใช้แทนลบ · project_admin เฉพาะโครงการตัวเอง · `tests/devices.test.mts` |
| AD-112 | หน้า "ดูตัวอย่าง manifest" ของอุปกรณ์ (เรียก `buildManifest`) | S | AD-111 | เสร็จ | 2026-11-17 · `/devices/[id]/manifest` + `GET /api/admin/devices/:id/manifest?at=YYYY-MM-DD` · เรียก `buildManifest` ตัวเดียวกับเครื่องจริง (ETag ตรงกัน) · ดูวันในอนาคตได้ · ไม่แตะ last_seen |
| AD-113 | ปิดช่อง: `GET /device/media/:id` ต้องเป็นสื่อที่อยู่ใน manifest ของอุปกรณ์นั้น | S | — | เสร็จ | 2026-11-17 · สร้าง manifest แล้วตรวจว่ามี mediaId นี้ ไม่มี = 404 · `tests/device.test.mts` |
| AD-114 | ปิดช่อง: `POST /device/play-logs` กรอง creative ที่ไม่มีอยู่ก่อน insert | S | — | เสร็จ | 2026-11-17 · รับเฉพาะ creative ที่แคมเปญ target โครงการของอุปกรณ์ · ตอบ `{accepted, rejected[clientLogId]}` (`PlayLogBatchResponse` ใน shared) — แอปลบ rejected ได้ · `tests/device.test.mts` |
| AD-115 | Test อัตโนมัติของ `buildManifest` (pglite) ใน CI | M | — | เสร็จ | 2026-11-17 · `pnpm test` (node:test + PGlite) 30 ข้อ: manifest 16, auth 7, device 7 · แทน smoke script เดิม · ลองทำโค้ดเสียแล้ว test จับได้ · CI `.github/workflows/ci.yml` (ยังไม่เคยรันบน GitHub) |
| AD-125 | API โฆษณาสำหรับแอป StationAnnouncer: `GET /api/station/projects/{code}/ads` ตามสเปก `StationAnnouncer/docs/ads-api-spec.md` · key ต่อโครงการ (ออกที่หน้าโครงการ) · media_url คงที่ · สื่อแนวตั้ง 9:16 ได้ด้วย · แคมเปญที่ตั้งเวลา/วัน/รอบต่อชั่วโมง/เจาะสาย-ป้าย ไม่ส่ง + เตือนในหน้าแคมเปญ | M | AD-124 | เสร็จ | 2026-11-18 ขอโดย Ahanthrik · ตัดสินแล้ว: ที่อยู่ = ระบบนี้ (แอปตั้ง URL/key โฆษณาแยก), รับสื่อทั้งแนวนอน/แนวตั้ง, เงื่อนไขที่แอปไม่รองรับ = ไม่ส่ง · migration `0007` (`project_settings.station_key_hash`) · ปุ่ม "ออก key" ที่หน้าโครงการ · `ad_id` = id ของ creative · `media_url` = `/api/station/projects/{code}/media/{id}?v=<sha256>` (โฮสต์เดียวกับ API, redirect ไป R2) · ลำดับ: ประกาศระบบ → คอนเทนต์โครงการ → โฆษณา · ขนาดไฟล์ยังใช้เพดานเดิม (ภาพ 10 MB, วิดีโอ 200 MB/30 s) ไม่ใช่ 2/30 MB ตามสเปกแอป · `tests/station-ads.test.mts` · **เหลือฝั่งแอป:** ช่องตั้ง URL/key โฆษณาแยก |
| AD-124 | สื่ออยู่ภายใต้ผู้ลงโฆษณา: คลังสื่อในหน้าผู้ลงโฆษณา (เอาเมนูคลังสื่อออก) · ทุกแคมเปญผูกผู้ลงโฆษณา (PR = ผู้ลงโฆษณาของโครงการ อัตโนมัติ, ประกาศระบบ = "EVT") · เลือกสื่อได้เฉพาะของผู้ลงโฆษณาของแคมเปญ | M | AD-105, AD-103 | เสร็จ | 2026-11-17 ขอโดย Ahanthrik · migration `0006` (`advertisers.project_code`/`is_evt`, `media_assets.advertiser_id`) · เมนู "ผู้ลงโฆษณา / สื่อ" → `/advertisers/[id]` = คลังสื่อของรายนั้น (เอา `/media` ออก) · sync โครงการสร้างผู้ลงโฆษณาของโครงการอัตโนมัติ · ประกาศระบบ = "EVT" · project_admin เห็นเฉพาะของโครงการตัวเอง · ผู้ลงโฆษณาโครงการ/EVT แก้ชื่อไม่ได้ · ใส่สื่อในแคมเปญได้เฉพาะสื่อของผู้ลงโฆษณาแคมเปญ · สื่อเดิมไม่มีผู้ลงโฆษณา (ต้องอัปโหลดใหม่) |
| AD-123 | รูปภาพ: กำหนดเวลาแสดง (วินาที) ตอนอัปโหลด + แก้ภายหลังได้ · ส่งใน manifest (media.durationMs) | S | AD-103 | เสร็จ | 2026-11-17 ขอโดย Ahanthrik · ภาพเริ่มที่ 10 วินาที · แก้ "แสดงนาน __ วินาที" ได้ในแต่ละแถวของรายการ (บันทึกเมื่อออกจากช่อง) (`PATCH /api/admin/media/:id`) · 1–30 วินาที ค่าเริ่มต้น 10 · ส่งใน manifest `media.durationMs` · **แก้บั๊ก:** ขอ URL ก่อนบันทึกแถว (ไม่ค้าง "อัปโหลดไม่เสร็จ") · **local ไม่มี R2 → เก็บไฟล์ใน `apps/web/.dev-storage/`** (`server/dev-storage.ts`, ปิดใน production) |
| AD-122 | จอในรถมีช่องทางเดียว "จอในรถ (ภาพ/วิดีโอ)" — เลิกใช้ช่องทางเสียงล้วน (announcer_audio) + ปิดอัปโหลดไฟล์เสียงล้วน | S | AD-120 | เสร็จ | 2026-11-17 ขอโดย Ahanthrik · `ACTIVE_CHANNELS` = จอในรถ (ภาพ/วิดีโอ) + จอป้าย · จอในรถรับเฉพาะ `announcer_screen` ใน manifest · ปิดอัปโหลดไฟล์เสียงล้วน · enum ใน DB คงไว้ (Postgres ลบค่า enum ไม่ได้) |
| AD-121 | หน้าคลังสื่อ: ปุ่มอัปโหลดให้ดูง่าย | S | AD-103 | เสร็จ | 2026-11-17 ขอโดย Ahanthrik · กล่องอัปโหลด + ปุ่มเขียว "เลือกไฟล์อัปโหลด" + ลากไฟล์มาวางได้ |
| AD-120 | ชื่อในหน้าเว็บ: อุปกรณ์ในรถเรียกว่า "จอในรถ" ทั้งระบบ | S | — | เสร็จ | 2026-11-17 ขอโดย Ahanthrik · เลิกใช้ "เสียงตามสาย" ในหน้าเว็บ · ช่องทาง "จอในรถ (เสียง)" / "จอในรถ (ภาพ/วิดีโอ)" · ป้ายชื่อที่ `(admin)/campaigns/labels.ts` · ชื่อในโค้ดไม่เปลี่ยน |
| AD-119 | เอาเมนูผู้ใช้ออก: บทบาทมาจากเมนูย่อย EVT Ad Content ใน evt-office (admin/sales/approver/project-admin) · ผู้ดูแลโครงการกำหนดในหน้าโครงการด้วย username | M | AD-117 | เสร็จ | ขอโดย Ahanthrik 2026-11-17 · **ฝั่งนี้เสร็จ:** ไม่มีเมนู/API ผู้ใช้แล้ว · บทบาทจาก `/api/mobile/me` (adContentAdmin/Sales/Approver/ProjectAdmin) อัปเดตทุก login · ผู้ดูแลโครงการเพิ่ม/ลบ username ที่หน้าโครงการ (super_admin) · **ฝั่ง evt-office**: branch `feat/ad-content-roles` (worktree `C:workspacesevt-office-ad-roles`, commit `571afec`, จาก main, ยังไม่ push) → merge + deploy แล้วสร้างเมนูย่อยใน Supabase · หลายบทบาท = เลือกสูงสุด (super_admin > ad_approver > project_admin > sales) · อัปเดต role ทุกครั้งที่ login |
| AD-118 | หน้าโครงการ: ปุ่มดึงข้อมูลโครงการ/สาย/ป้ายจากระบบโครงการเดินรถ (Station API) + แสดงเวลาดึงล่าสุด | S | AD-102 | เสร็จ | 2026-11-17 · ปุ่ม "ดึงข้อมูลโครงการ" ในหน้า `/projects` (super_admin) → `POST /api/admin/projects/sync` = งานเดียวกับ cron `sync-refs` · แสดงเวลาดึงล่าสุด · กันกดถี่ 1 นาที · ไม่ได้ตั้ง Station API → แจ้ง · audit สรุปจำนวนสาย/ป้าย · `tests/sync-refs.test.mts` |
| AD-117 | Login ร่วมกับ evt-office (ใช้บัญชี portal.evthai.com) | M | AD-007 | เสร็จ | 2026-11-17 **ทดสอบ login จริงผ่านแล้ว** (บัญชี administrator ผ่าน evt-office-api.vercel.app → super_admin อัตโนมัติ) · เมนู /ad-content สร้างใน Supabase แล้ว · 2026-11-17 **ฝั่งนี้เสร็จ**: ตั้ง `EVT_OFFICE_API_URL` → login ด้วย username/รหัสผ่าน (+OTP) ของ portal ผ่าน `/api/mobile/auth/login` + `/me` แล้วคืน token ทันที · ต้องมีสิทธิ์ดูเมนู `/ad-content` · admin ของ portal = super_admin อัตโนมัติ คนอื่นให้ super_admin เพิ่ม username ที่ `/users` · ไม่เก็บรหัสผ่าน (migration `0005`) · `tests/evt-login.test.mts` · **ฝั่ง evt-office merge เข้า main แล้ว** (PR #3 `9ec4ab3`, 2026-11-17) · **ตอน deploy (AD-005):** ตั้ง `EVT_OFFICE_API_URL` (ตอนนี้ `api.evthai.com` ยังไม่มี DNS — ใช้ `https://evt-office-api.vercel.app`) · ตั้ง `AD_CONTENT_URL` ที่ portal เมื่อได้โดเมนระบบนี้ · ให้สิทธิ์ดูเมนูกับกลุ่มที่ต้องใช้ |
| AD-116 | ใช้ theme เว็บตาม evt-office (สี ฟอนต์ layout โลโก้) | M | AD-008 | เสร็จ | 2026-11-17 · สี `brand` (#00652E) ใน `globals.css` · ฟอนต์ Montserrat + IBM Plex Sans Thai · sidebar เขียวเข้มแบบ evt-office (`(admin)/admin-shell.tsx`, ย่อได้, มือถือเป็นลิ้นชัก) · หน้า login/เปลี่ยนรหัสแบบ evt-office (`app/auth-card.tsx`) · โลโก้/favicon จาก evt-office |

## เฟส 2 — เชื่อมอุปกรณ์ (เป้าหมาย 23 ม.ค. 2027)

งานฝั่ง Android ทำในรีโป `StationAnnouncer` (`C:\workspaces\StationAnnouncer`, github.com/ahanthrik/StationAnnouncer)

| # | งาน | ขนาด | ขึ้นกับ | สถานะ | หมายเหตุ |
|---|---|---|---|---|---|
| AD-201 | แอป: ตั้งค่า device key + base URL (เหมือน `STATION_API_*`) | S | AD-111 | รอเริ่ม | |
| AD-202 | แอป: WorkManager sync manifest (If-None-Match) + ตาราง Room | M | AD-201 | รอเริ่ม | สเปก JSON = `packages/shared/src/manifest.ts` |
| AD-203 | แอป: ดาวน์โหลดสื่อล่วงหน้า + ตรวจ sha256 + ลบไฟล์ที่ไม่อยู่ใน manifest | M | AD-202 | รอเริ่ม | ห้าม stream ทุกรอบ |
| AD-204 | แอป: ตัวจัดคิวเล่น (priority, ช่วงเวลา, รอบต่อชั่วโมง, สัดส่วน PR) + Media3 ExoPlayer | L | AD-203 | รอเริ่ม | |
| AD-205 | แอป: audio focus — TTS ประกาศสถานีตัด/หยุดโฆษณาแล้วเล่นต่อ | M | AD-204 | รอเริ่ม | เกณฑ์ M2 |
| AD-206 | แอป: บันทึก play log ลง Room + ส่งเป็นชุด (สูงสุด 500/ชุด) | M | AD-204 | รอเริ่ม | |
| AD-207 | ประกาศฉุกเฉิน: หน้าส่งในหลังบ้าน + FCM จาก API + แอปรับแล้วเล่นทันที | M | AD-201 | พัก | 2026-11-17 **ฝั่งหลังบ้านเสร็จ**: หน้า `/emergency` + `/api/admin/emergency` · ตาราง `emergency_broadcasts` (migration `0004`) · manifest มี `emergencies[]` (เพิ่มแบบไม่ทำลายของเดิม, ETag เดิมไม่เปลี่ยนถ้าไม่มีประกาศ) · FCM HTTP v1 ส่งแค่ `{type:"sync",reason,id}` ไม่มีข้อความ · ต้องตั้ง `FCM_SERVICE_ACCOUNT_JSON` · `tests/emergency.test.mts`, `tests/fcm.test.mts` · **เหลือฝั่งแอป** (รับ push → sync → TTS) ใน StationAnnouncer |
| AD-208 | ทดสอบภาคสนาม 1 คัน 1 วันเต็ม | S | AD-205, AD-206 | รอเริ่ม | = M2 |
| AD-301 | Player จอป้าย (Android kiosk หรือ PWA) | L | D-2, AD-204 | รอเริ่ม | D-2: Android box → ใช้ module player ร่วมกับ AD-204 |

## เฟส 3 — นำร่อง (เป้าหมาย 20 ก.พ. 2027)

| # | งาน | ขนาด | ขึ้นกับ | สถานะ | หมายเหตุ |
|---|---|---|---|---|---|
| AD-401 | รายงาน PoP: ต่อแคมเปญ/โครงการ/อุปกรณ์/วัน + export CSV | M | AD-206 | เสร็จ | 2026-11-17 · หน้า `/reports` + `GET /api/admin/reports/plays` (JSON/CSV) · แยกตามแคมเปญ/โครงการ/อุปกรณ์/วัน · กรองแคมเปญ/โครงการ · project_admin เห็นเฉพาะโครงการตัวเอง · CSV มี BOM + กันสูตร Excel · `tests/reports.test.mts` (ส่ง log ผ่าน API → rollup → รายงาน) · ข้อมูลจริงมาหลัง AD-206 |
| AD-402 | หน้าสถานะอุปกรณ์ (last seen, เวอร์ชันแอป, manifest ETag) + แจ้งเตือนเมื่อเงียบเกิน N ชม. | M | AD-202 | เสร็จ | 2026-11-17 · สถานะในหน้า `/devices`: ออนไลน์ (≤ 30 นาที) / หลุด / เงียบเกิน 6 ชม. / ไม่เคยเชื่อมต่อ + "ยังไม่ได้คอนเทนต์ล่าสุด" (เทียบ ETag) · หน้าแรกเตือนจำนวนเครื่องเงียบ + งานรออนุมัติ · เกณฑ์อยู่ที่ `packages/shared/src/device-health.ts` · **ยังไม่ได้ส่งแจ้งเตือนออกนอกระบบ (อีเมล/LINE) — รอเลือกช่องทาง** |
| AD-403 | ลบ object ใน R2 ของสื่อที่ถูกลบ/หมดอายุ (cron) | S | AD-103 | เสร็จ | 2026-11-17 · งาน `purge-media` (`/api/cron/purge-media`, เพิ่มใน `cron.sql` 03:50 น.) · ลบ object ของสื่อที่ลบเกิน 7 วัน + อัปโหลดค้างเกิน 1 วัน · ข้ามที่ยังใช้อยู่ · บันทึก `purged_at` (migration `0003`) · ทีละ 200 · `tests/jobs.test.mts` |
| AD-404 | ติดตั้งโครงการนำร่อง + อบรม project_admin | M | D-3 | รอเริ่ม | D-3: นำร่องที่โครงการจุฬาลงกรณ์มหาวิทยาลัย · 25 อุปกรณ์ (D-1) |
| AD-405 | ขึ้น production: Vercel/Supabase ตาม D-7, backup ผ่าน evt-office-db-sync, DPA/RoPA, MFA | M | D-7, O-3 | รอเริ่ม | = M4 · D-7: แผนฟรีทั้งคู่ — ⚠ Hobby ห้ามใช้เชิงพาณิชย์ (O-1) |

## เฟส 4 — ขยาย (ไตรมาส 2/2027)

| # | งาน | ขนาด | สถานะ |
|---|---|---|---|
| AD-501 | Geofence บนแอป (เล่นเมื่อเข้าใกล้ป้าย) + target ระดับสายสำหรับรถ (ต้องรู้สายที่รถวิ่งจาก fleet) | L | รอเริ่ม |
| AD-502 | Worker แปลงไฟล์ + loudnorm (−16 LUFS) นอก Vercel | L | รอเริ่ม |
| AD-503 | Inventory / จองพื้นที่ / ราคา | L | รอเริ่ม |
| AD-504 | พอร์ทัลผู้ลงโฆษณา | L | รอเริ่ม |
| AD-505 | แบ่ง partition `play_logs` รายเดือน (ถ้าข้อมูลโต) | M | รอเริ่ม |
