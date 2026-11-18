// sync-refs (AD-006) — ดึงโครงการ/สาย/ป้ายจาก Station API ชุดเดียวกับ StationAnnouncer · fetch ปลอม (ไม่ต่อ fleet จริง)
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
Object.assign(process.env, { STATION_API_BASE_URL: "https://fleet.test/v1/", STATION_API_KEY: "test-key" });
let projects = [{ project_code: "CU", project_name: "จุฬาลงกรณ์มหาวิทยาลัย" }];
const calls: { url: string; key: string | null }[] = [];
globalThis.fetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, key: new Headers(init.headers).get("x-api-key") });
  if (url.endsWith("/projects")) return new Response(JSON.stringify({ projects }));
  // รูปแบบเดียวกับ RemoteModel.kt ของแอป: route_path / announce_name_* มีได้ · location เป็น null ได้
  return new Response(
    JSON.stringify({
      routes: [
        {
          route_id: 1,
          route_name: "สาย 1",
          route_color: "#ff0000",
          route_path: { coordinates: [[100.53, 13.73]] },
          stops: [
            { sequence: 1, stop_id: 101, stop_name: "S101", location: { coordinates: [100.532, 13.738] }, display_name_th: "ศาลาพระเกี้ยว", announce_name_th: "ศาลา" },
            { sequence: 2, stop_id: 102, stop_name: "S102", location: null, display_name_th: "ป้ายใหม่ยังไม่มีพิกัด" },
            { sequence: 3, stop_id: 103, stop_name: "S103", location: { coordinates: [100.533, 13.736] } },
          ],
        },
      ],
    }),
  );
}) as typeof fetch;
const { syncRefs } = await import("../src/server/jobs");

test("ใช้ endpoint + header เดียวกับแอป · ข้ามป้ายที่ไม่มีพิกัดโดยไม่ล้มทั้งรอบ", async () => {
  const r = await syncRefs();
  assert.deepEqual(r.detail.CU, { routes: 1, stops: 2, skippedNoLocation: 1 });
  assert.deepEqual(calls.map((c) => c.url), ["https://fleet.test/v1/projects", "https://fleet.test/v1/projects/CU/route-stops"]);
  assert.ok(calls.every((c) => c.key === "test-key"));
  const stops = await db.select().from(s.stopRefs);
  assert.deepEqual(stops.map((x: any) => [x.stopId, x.nameTh]).sort(), [[101, "ศาลาพระเกี้ยว"], [103, "S103"]]);
  const seq = await db.select().from(s.routeStopRefs);
  assert.deepEqual(seq.map((x: any) => x.stopId).sort(), [101, 103]);
});

test("ปุ่มดึงข้อมูล (AD-118): super_admin เท่านั้น · ถี่เกิน 1 นาที → 429 · ไม่ได้ตั้งค่า → 503 · audit", async () => {
  const { app } = await import("../src/server/app");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash("pw", 4);
  await db.insert(s.users).values([
    { evtUsername: "root", displayName: "Root", passwordHash: hash, role: "super_admin" },
    { evtUsername: "pa", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ]);
  const cookieFor = async (username: string) => {
    // login ผ่าน app.request ตรง (fetch ปลอมใช้แค่ Station API)
    const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: "pw" }) });
    return res.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  const sync = async (cookie: string) => {
    const res = await app.request("/api/admin/projects/sync", { method: "POST", headers: { cookie } });
    return { status: res.status, body: await res.json() };
  };
  const root = await cookieFor("root");
  assert.equal((await sync(await cookieFor("pa"))).status, 403);
  // เพิ่ง sync ในเทสต์ก่อนหน้า → ถี่เกิน
  assert.equal((await sync(root)).body.error, "too_soon");
  await db.update(s.projectRefs).set({ syncedAt: new Date(Date.now() - 120e3) });
  const ok = await sync(root);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.projects, 1);
  const [log] = (await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "project"))).slice(-1);
  assert.match(log.detail, /ดึงข้อมูลจากระบบโครงการเดินรถ 1 โครงการ · CU: 1 สาย 2 ป้าย \(ข้าม 1 ป้ายไม่มีพิกัด\)/);
  await db.update(s.projectRefs).set({ syncedAt: new Date(Date.now() - 120e3) });
  const saved = process.env.STATION_API_KEY;
  delete process.env.STATION_API_KEY;
  assert.equal((await sync(root)).body.error, "not_configured");
  process.env.STATION_API_KEY = saved;
});

test("โครงการหายจาก fleet → active=false (ไม่ลบ)", async () => {
  projects = [{ project_code: "KU", project_name: "เกษตร" }];
  await syncRefs();
  const [cu] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, "CU"));
  assert.equal(cu.active, false);
});
