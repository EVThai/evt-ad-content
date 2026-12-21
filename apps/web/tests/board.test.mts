// จอป้ายสถานี (StationBoard): โครงการ · สายพร้อมลำดับป้าย · ตำแหน่งล่าสุดของรถในโครงการ (เลขรถเท่านั้น) · ต้องมี key แอป
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { busNumber } = await import("../src/server/board");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }, { projectCode: "OLD", name: "เลิก", active: false }]);
await db.insert(s.routeRefs).values([
  { routeId: 16, projectCode: "CU", name: "เส้นทางที่ 1", color: "#c1223f" },
  { routeId: 17, projectCode: "CU", name: "เส้นทางที่ 2", color: "#2c69de" },
  { routeId: 99, projectCode: "CU", name: "ปิดแล้ว", active: false },
  { routeId: 30, projectCode: "KU", name: "สายเดียวป้ายเดียว" },
]);
await db.insert(s.stopRefs).values([
  { stopId: 1, projectCode: "CU", nameTh: "ศาลาพระเกี้ยว", nameEn: "Sala Phra Kiew", lat: 13.7387, lon: 100.5323 },
  { stopId: 2, projectCode: "CU", nameTh: "คณะอักษรศาสตร์", nameEn: "Faculty of Arts", lat: 13.7368, lon: 100.5332 },
  { stopId: 3, projectCode: "CU", nameTh: "สามย่าน", lat: 13.7325, lon: 100.5297 },
  { stopId: 4, projectCode: "CU", nameTh: "ป้ายเลิกใช้", lat: 13.73, lon: 100.53, active: false },
  { stopId: 9, projectCode: "KU", nameTh: "เกษตร", lat: 13.84, lon: 100.57 },
]);
await db.insert(s.routeStopRefs).values([
  // สาย 1 วนกลับต้นทาง; ป้าย 4 เลิกใช้แล้วต้องหายจากลำดับ
  ...[1, 2, 4, 3, 1].map((stopId, i) => ({ routeId: 16, stopId, sequence: i + 1 })),
  ...[2, 3].map((stopId, i) => ({ routeId: 17, stopId, sequence: i + 1 })),
  { routeId: 30, stopId: 9, sequence: 1 },
]);

const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.users).values({ email: "root@evthai.com", displayName: "root", passwordHash: hash, role: "super_admin" });
const root = (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "root@evthai.com", password: PASSWORD }) }))
  .headers.get("set-cookie")!.split(";")[0];
const apiKey = ((await (await app.request("/api/admin/app-keys", { method: "POST", headers: { cookie: root, "content-type": "application/json" }, body: JSON.stringify({ label: "board" }) })).json()) as { apiKey: string }).apiKey;
const get = (path: string, key = apiKey) => app.request(`/api/station/board${path}`, { headers: { "x-api-key": key } });

// รถ 3 คันในโครงการ CU + 1 คันโครงการอื่น
const ago = (sec: number) => new Date(Date.now() - sec * 1000);
const bus = async (installId: string, v: Partial<typeof s.appInstalls.$inferInsert>) => {
  const [row] = await db.insert(s.appInstalls).values({ installId, projectCode: "CU", ...v }).returning();
  return row;
};
const fresh = await bus("a", { label: "รถ 12 สาย 1", plateNumber: "1กข 2345", currentRouteId: 16, locationLat: 13.737, locationLng: 100.533, locationAccuracyM: 6, locationAt: ago(20) });
await db.insert(s.appLocationLogs).values([
  { appInstallId: fresh.id, at: ago(50), lat: 13.736, lng: 100.533, speedKmh: 10, bearing: 10 },
  { appInstallId: fresh.id, at: ago(20), lat: 13.737, lng: 100.533, speedKmh: 18.5, bearing: 175 },
]);
await bus("b", { label: "รถ 7", currentRouteId: 17, locationLat: 13.735, locationLng: 100.531, locationAt: ago(400) }); // พิกัดเก่า
await bus("c", { label: "รถ 8", currentRouteId: 17, locationLat: 13.735, locationLng: 100.531, locationAt: ago(10), outOfService: true }); // งดให้บริการ
await bus("d", { label: null, currentRouteId: null, locationLat: 13.735, locationLng: 100.531, locationAt: ago(10) }); // ไม่ได้เปิดเส้นทาง
await bus("e", { label: "รถ 3", projectCode: "KU", currentRouteId: 30, locationLat: 13.84, locationLng: 100.57, locationAt: ago(10) }); // คนละโครงการ
await bus("f", { label: "รถ 21", currentRouteId: 17, locationLat: 13.733, locationLng: 100.530, locationAt: ago(30), disabledAt: new Date() }); // ปิดใช้เครื่อง

describe("จอป้ายสถานี", () => {
  test("ต้องมี key แอป", async () => {
    assert.equal((await get("/projects", "x".repeat(30))).status, 401);
    assert.equal((await app.request("/api/station/board/projects")).status, 401);
  });

  test("โครงการที่มีสายใช้งาน (อย่างน้อย 2 ป้าย) เท่านั้น", async () => {
    const r = await get("/projects");
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), [{ code: "CU", name: "จุฬา" }]);
  });

  test("สายพร้อมลำดับป้าย (ข้ามป้าย/สายที่เลิกใช้) และป้ายที่มีสายผ่านพร้อมพิกัด", async () => {
    const r = await get("/projects/CU");
    assert.equal(r.status, 200);
    const p = (await r.json()) as any;
    assert.equal(p.tracker_url, "https://tracker.evthai.dev/project/CU");
    assert.deepEqual(p.routes.map((x: any) => [x.id, x.stops]), [[16, [1, 2, 3, 1]], [17, [2, 3]]]);
    assert.deepEqual(p.stops.map((x: any) => x.id), [1, 2, 3]);
    assert.deepEqual(p.stops[0], { id: 1, th: "ศาลาพระเกี้ยว", en: "Sala Phra Kiew", lat: 13.7387, lon: 100.5323 });
    assert.equal((await get("/projects/NOPE")).status, 404);
    assert.equal((await get("/projects/OLD")).status, 404);
  });

  test("ตำแหน่งรถ: เฉพาะคันที่เปิดเส้นทาง พิกัดใหม่ ให้บริการอยู่ ในโครงการนี้ · ส่งเลขรถ ไม่ส่งทะเบียน", async () => {
    const r = await get("/projects/CU/buses");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    const body = (await r.json()) as any;
    assert.equal(body.project_code, "CU");
    assert.equal(body.buses.length, 1);
    const b = body.buses[0];
    assert.deepEqual({ ...b, at: undefined }, { bus_label: "12", route_id: 16, lat: 13.737, lng: 100.533, accuracy_m: 6, speed_kmh: 18.5, bearing: 175, at: undefined });
    assert.ok(!JSON.stringify(body).includes("2345"));
    assert.equal((await get("/projects/NOPE/buses")).status, 404);
  });

  test("เลขรถจากชื่อที่ผู้ดูแลตั้ง", () => {
    assert.equal(busNumber("รถ 12 สาย 1"), "12");
    assert.equal(busNumber("คันที่3"), "3");
    assert.equal(busNumber("รถสำรอง"), null);
    assert.equal(busNumber(null), null);
  });
});

void eq;
