// smoke test ของ API อุปกรณ์ (/api/device/*) — รันด้วย PGlite ไม่ต้องมีฐานข้อมูล/R2 จริง
// pnpm --filter @evt/ad-web smoke:device · ทุกบรรทัดต้องเป็น ok
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync } from "fs";
import * as schema from "../../../packages/db/src/drizzle/schema";
// presigned URL คำนวณในเครื่อง ไม่ต่อ R2 — ใส่ค่าปลอมได้
Object.assign(process.env, { R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test", R2_BUCKET: "test" });
const pg = new PGlite();
for (const st of readFileSync(new URL("../../../packages/db/drizzle/0000_init.sql", import.meta.url),"utf8").split("--> statement-breakpoint")) await pg.exec(st);
const db = drizzle(pg, { schema }) as any;
(globalThis as any).__evtAdDb = db; // getDb() ใช้ตัวนี้แทน Pool จริง
const { app } = await import("../src/server/app");
const s = schema;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "X", name: "อื่น" }]);
const media = async (key: string) =>
  (await db.insert(s.mediaAssets).values({ r2Key: key, kind: "video", mime: "video/mp4", originalName: key, bytes: 10, sha256: "a".repeat(64) }).returning())[0];
const mOwn = await media("own.mp4");
const mOther = await media("other.mp4");
const mDraft = await media("draft.mp4");
const past = new Date(Date.now() - 86400e3);
const campaign = async (project: string, status: string, mediaId: string) => {
  const [c] = await db.insert(s.campaigns).values({ name: project + status, kind: "system", status, startsAt: past }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: project });
  const [cr] = await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId }).returning();
  return cr;
};
const crOwn = await campaign("CU", "approved", mOwn.id);
await campaign("X", "approved", mOther.id);
await campaign("CU", "draft", mDraft.id);
const KEY = "device-key-for-smoke-test-0001";
await db.insert(s.devices).values({ code: "S1", type: "smart_sign", projectCode: "CU", keyHash: sha(KEY) });

let fails = 0;
const check = (name: string, cond: boolean) => { console.log(cond ? "ok  " : "FAIL", name); if (!cond) fails++; };
const get = (path: string, key = KEY) => app.request(path, { headers: { "x-device-key": key } });

// AD-113: โหลดได้เฉพาะสื่อใน manifest ของตัวเอง
check("ไม่มี key → 401", (await app.request(`/api/device/media/${mOwn.id}`)).status === 401);
const own = await get(`/api/device/media/${mOwn.id}`);
check("สื่อใน manifest → 302 ไป R2", own.status === 302 && (own.headers.get("location") ?? "").includes("own.mp4"));
check("สื่อของโครงการอื่น → 404", (await get(`/api/device/media/${mOther.id}`)).status === 404);
check("สื่อของแคมเปญ draft → 404", (await get(`/api/device/media/${mDraft.id}`)).status === 404);
check("id ผิดรูป → 404", (await get(`/api/device/media/not-a-uuid`)).status === 404);
check("id ตัวพิมพ์ใหญ่ → 302", (await get(`/api/device/media/${mOwn.id.toUpperCase()}`)).status === 302);

// AD-114: play log ที่ creative ไม่มี / เป็นของโครงการอื่น ไม่ทำให้ทั้งชุด fail
const crOther = (await db.select().from(s.creatives).where(eq(s.creatives.mediaId, mOther.id)))[0];
const log = (id: string, creativeId: string) => ({ clientLogId: id, creativeId, startedAt: new Date().toISOString(), playedMs: 1000, completed: true });
const post = (logs: unknown[]) =>
  app.request("/api/device/play-logs", { method: "POST", headers: { "x-device-key": KEY, "content-type": "application/json" }, body: JSON.stringify({ logs }) });
const r1 = await post([log("a", crOwn.id), log("b", "00000000-0000-4000-8000-000000000000"), log("c", crOther.id), log("d", crOwn.id.toUpperCase())]);
const b1 = await r1.json();
check("ชุดปน → 200", r1.status === 200);
check("accepted 2 (a, d) · rejected [b, c]", b1.accepted === 2 && JSON.stringify(b1.rejected) === '["b","c"]');
check("DB มี 2 แถว", (await db.select().from(s.playLogs)).length === 2);
const b2 = await (await post([log("a", crOwn.id)])).json();
check("ส่งซ้ำ → ไม่เพิ่มแถว", b2.accepted === 1 && (await db.select().from(s.playLogs)).length === 2);
const b3 = await (await post([log("z", crOther.id)])).json();
check("ทั้งชุดใช้ไม่ได้ → accepted 0 ไม่ error", b3.accepted === 0 && b3.rejected[0] === "z");

process.exitCode = fails ? 1 : 0;
