# CLAUDE.md

ไฟล์นำทาง — ข้อเท็จจริงอยู่ข้างโค้ด อย่าคัดลอกมาไว้ที่นี่

- เริ่มที่ `docs/HANDOFF.md` (แผนที่โค้ด, API, กติกา, TODO) แล้วหยิบงานจาก `docs/TASK-QUEUE.md`
- อัปเดตสถานะใน `docs/TASK-QUEUE.md` และบันทึกท้าย `docs/HANDOFF.md` ทุกครั้งที่เริ่ม/เสร็จงาน
- Schema ต้นฉบับ: `packages/db/src/drizzle/schema.ts` · สเปก manifest (สัญญากับแอป Android): `packages/shared/src/manifest.ts`
- **ก่อนเปิด PR เข้า `main` ทุกครั้ง ต้องรัน Playwright E2E (`pnpm --filter @evt/ad-web e2e`) ให้ผ่าน** — hook `.claude/hooks/e2e-before-pr.mjs` รันให้อัตโนมัติและบล็อก `gh pr create` ถ้าไม่ผ่าน · PR ที่มี migration ต้องรัน migration บน production ก่อน merge
- กฎว่าคอนเทนต์ไหนขึ้นที่ไหน: `apps/web/src/server/manifest.ts` — แก้แล้วต้องรัน `pnpm test` (`apps/web/tests/manifest.test.mts`)
- ข้อมูลโครงการ/สาย/ป้าย เป็นของ evt-fleet-mangement — ห้ามแก้ที่นี่
- PDPA: ห้ามเก็บข้อมูลผู้โดยสาร/ผู้ติดต่อผู้ลงโฆษณา · ห้ามส่งข้อมูลส่วนบุคคลออกนอกองค์กร · พิกัดดิบของรถเก็บได้ (Ahanthrik ยืนยัน 2026-12-14, AD-175) เก็บ 7 วัน (`server/location.ts`)
- หน่วยทั้งหมดเป็น metric
