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

test("โครงการหายจาก fleet → active=false (ไม่ลบ)", async () => {
  projects = [{ project_code: "KU", project_name: "เกษตร" }];
  await syncRefs();
  const [cu] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, "CU"));
  assert.equal(cu.active, false);
});
