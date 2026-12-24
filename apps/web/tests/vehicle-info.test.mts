// ข้อมูลรถ (AD-160): เลขทะเบียนจากแอป (พร้อมเส้นทาง / แยก) · งดให้บริการ · เลข Chassis จากเว็บ · ส่งกลับใน device/state · audit
// · device/vehicle (AD-179) อ่านอย่างเดียว ให้แอปดึงเลข Chassis
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { desc, eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.routeRefs).values({ routeId: 7, projectCode: "CU", name: "สาย 7" });
const hash = await bcrypt.hash(PASSWORD, 10);
const users = await db
  .insert(s.users)
  .values(["super_admin", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[1].id, projectCode: "KU" });
const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const C = { root: await cookieFor("super_admin"), pa: await cookieFor("project_admin") };

const apiKey = ((await (await app.request("/api/admin/app-keys", { method: "POST", headers: { cookie: C.root, "content-type": "application/json" }, body: JSON.stringify({ label: "test" }) })).json()) as { apiKey: string }).apiKey;
const station = (path: string, body: unknown, deviceKey?: string) =>
  app.request(`/api/station${path}`, {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json", ...(deviceKey ? { "x-device-key": deviceKey } : {}) },
    body: JSON.stringify(body),
  });
const reg = (await (await station("/devices/register", { install_id: "11111111-2222-4333-8444-555555555555", model: "Galaxy A07" })).json()) as { device_id: string; device_key: string };
const KEY = reg.device_key;
const row = async () => (await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, reg.device_id)))[0];
const lastAudit = async () => (await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, reg.device_id)).orderBy(desc(s.auditLogs.id)).limit(1))[0];
const state = async () =>
  (await (await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": KEY } })).json()) as { plate_number: string | null; chassis_number: string | null; out_of_service: boolean };

describe("เลขทะเบียนจากแอป", () => {
  test("ส่งพร้อมเส้นทาง → บันทึก (ยุบช่องว่าง) · audit ผู้ทำเป็นเครื่อง · device/state ส่งกลับ", async () => {
    const r = await station("/device/choice", { project_code: "CU", route_id: 7, plate_number: "  1กข   1234 กรุงเทพมหานคร " }, KEY);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { plate_number: string }).plate_number, "1กข 1234 กรุงเทพมหานคร");
    assert.equal((await row()).plateNumber, "1กข 1234 กรุงเทพมหานคร");
    const a = await lastAudit();
    assert.equal(a.actorKind, "device");
    assert.deepEqual(a.changes.plateNumber, [null, "1กข 1234 กรุงเทพมหานคร"]);
    assert.match(a.detail, /เลขทะเบียน \(ไม่มี\) → 1กข 1234/);
    assert.equal((await state()).plate_number, "1กข 1234 กรุงเทพมหานคร");
  });

  test("แอปเก่าไม่ส่งช่องเลขทะเบียน → ไม่ล้างค่าเดิม · เส้นทาง/เลขเดิม = ไม่บันทึก audit ซ้ำ", async () => {
    const before = await lastAudit();
    await station("/device/choice", { project_code: "CU", route_id: 7 }, KEY);
    assert.equal((await row()).plateNumber, "1กข 1234 กรุงเทพมหานคร");
    await station("/device/choice", { project_code: "CU", route_id: 7, plate_number: "1กข 1234 กรุงเทพมหานคร" }, KEY);
    assert.equal((await lastAudit()).id, before.id);
  });

  test("แก้เลขทะเบียนแยก (device/status) · ส่งว่าง = ล้าง · ยาวเกิน / ชนิดผิด → 400", async () => {
    assert.equal((await station("/device/status", { plate_number: "x".repeat(31) }, KEY)).status, 400);
    assert.equal((await station("/device/status", { plate_number: 1234 }, KEY)).status, 400);
    assert.equal((await station("/device/status", { plate_number: "2ขค 5678" }, KEY)).status, 200);
    assert.equal((await row()).plateNumber, "2ขค 5678");
    await station("/device/status", { plate_number: "" }, KEY);
    assert.equal((await row()).plateNumber, null);
    await station("/device/status", { plate_number: "2ขค 5678" }, KEY);
  });
});

describe("งดให้บริการ", () => {
  test("กดงด → บันทึกสถานะ + เวลาที่กดบนเครื่อง · กลับมาให้บริการ · audit", async () => {
    const pressed = new Date(Date.now() - 5 * 60e3).toISOString();
    const r = await station("/device/status", { out_of_service: true, changed_at: pressed }, KEY);
    assert.deepEqual(await r.json(), { ok: true, out_of_service: true, plate_number: "2ขค 5678" });
    let d = await row();
    assert.equal(d.outOfService, true);
    assert.equal(d.serviceChangedAt!.toISOString(), pressed);
    assert.equal((await lastAudit()).detail, "คนขับกดงดให้บริการ");
    assert.equal((await state()).out_of_service, true);

    await station("/device/status", { out_of_service: false }, KEY);
    d = await row();
    assert.equal(d.outOfService, false);
    assert.equal((await lastAudit()).detail, "คนขับกดกลับมาให้บริการ");
  });

  test("ส่งช้า (เวลากดเก่ากว่าสถานะล่าสุด) → ไม่ย้อนสถานะ · เวลาล้ำอนาคต/เก่ากว่า 7 วัน → ใช้เวลาเซิร์ฟเวอร์", async () => {
    const latest = (await row()).serviceChangedAt!;
    const stale = new Date(latest.getTime() - 60e3).toISOString();
    await station("/device/status", { out_of_service: true, changed_at: stale }, KEY);
    assert.equal((await row()).outOfService, false, "รายการเก่ามาถึงทีหลัง");

    const future = new Date(Date.now() + 3600e3).toISOString();
    const t0 = Date.now();
    await station("/device/status", { out_of_service: true, changed_at: future }, KEY);
    const d = await row();
    assert.equal(d.outOfService, true);
    assert.ok(d.serviceChangedAt!.getTime() >= t0 - 1000 && d.serviceChangedAt!.getTime() <= Date.now() + 1000);
    await station("/device/status", { out_of_service: false }, KEY);
  });

  test("body ผิด → 400 · ไม่มี device key / เครื่องถูกปิดใช้ → 401/403", async () => {
    assert.equal((await station("/device/status", { out_of_service: "yes" }, KEY)).status, 400);
    assert.equal((await station("/device/status", {}, KEY)).status, 400);
    assert.equal((await station("/device/status", { out_of_service: true })).status, 401);
    await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, reg.device_id));
    assert.equal((await station("/device/status", { out_of_service: true }, KEY)).status, 403);
    await db.update(s.appInstalls).set({ disabledAt: null }).where(eq(s.appInstalls.id, reg.device_id));
  });
});

describe("แบตเตอรี่โทรศัพท์ (AD-168)", () => {
  const ask = (headers: Record<string, string>) => app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": KEY, ...headers } });

  test("ส่งมากับ device/state → เก็บค่าล่าสุด + เวลา · หน้าอุปกรณ์ได้ค่า", async () => {
    assert.equal((await ask({ "x-battery-pct": "45", "x-battery-charging": "true" })).status, 200);
    let d = await row();
    assert.equal(d.batteryPct, 45);
    assert.equal(d.batteryCharging, true);
    assert.ok(d.batteryAt && Date.now() - d.batteryAt.getTime() < 60e3);
    await ask({ "x-battery-pct": "12", "x-battery-charging": "false" });
    d = await row();
    assert.deepEqual([d.batteryPct, d.batteryCharging], [12, false]);
    const { installs } = (await (await app.request("/api/admin/app-installs", { headers: { cookie: C.root } })).json()) as { installs: Record<string, unknown>[] };
    const i = installs.find((x) => x.id === reg.device_id)!;
    assert.deepEqual([i.batteryPct, i.batteryCharging, typeof i.batteryAt], [12, false, "string"]);
  });

  test("แอปเก่าไม่ส่ง / ค่าผิด (เกิน 100, ติดลบ, ทศนิยม, ไม่ใช่ตัวเลข) → ไม่แตะค่าเดิม · สถานะชาร์จอ่านไม่ออก = null", async () => {
    for (const pct of [undefined, "101", "-5", "45.5", "abc", ""]) {
      const r = await ask(pct === undefined ? {} : { "x-battery-pct": pct });
      assert.equal(r.status, 200, "ค่าแบตผิดไม่ทำให้การถามสถานะล้ม");
      assert.equal((await row()).batteryPct, 12, `pct=${pct}`);
    }
    await ask({ "x-battery-pct": "100", "x-battery-charging": "maybe" });
    const d = await row();
    assert.deepEqual([d.batteryPct, d.batteryCharging], [100, null]);
    await ask({ "x-battery-pct": "0", "x-battery-charging": "1" });
    assert.deepEqual([(await row()).batteryPct, (await row()).batteryCharging], [0, true]);
  });
});

describe("หลังบ้าน", () => {
  const patch = (cookie: string, body: unknown) =>
    app.request(`/api/admin/app-installs/${reg.device_id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });

  test("รายการเครื่องมีเลขทะเบียน / Chassis / สถานะงดให้บริการ", async () => {
    await station("/device/status", { out_of_service: true }, KEY);
    const { installs } = (await (await app.request("/api/admin/app-installs", { headers: { cookie: C.root } })).json()) as { installs: Record<string, unknown>[] };
    const i = installs.find((x) => x.id === reg.device_id)!;
    assert.equal(i.plateNumber, "2ขค 5678");
    assert.equal(i.outOfService, true);
    assert.ok(i.serviceChangedAt);
    await station("/device/status", { out_of_service: false }, KEY);
  });

  test("กรอกเลข Chassis (ตัวพิมพ์ใหญ่) · ว่าง = ล้าง · ยาวเกิน → 400 · audit มีค่าเดิม → ใหม่", async () => {
    assert.equal((await patch(C.root, { chassisNumber: " mr0fz29g001234567 " })).status, 200);
    assert.equal((await row()).chassisNumber, "MR0FZ29G001234567");
    const a = await lastAudit();
    assert.equal(a.actorKind, "user");
    assert.deepEqual(a.changes.chassisNumber, [null, "MR0FZ29G001234567"]);
    assert.equal((await patch(C.root, { chassisNumber: "x".repeat(31) })).status, 400);
    await patch(C.root, { chassisNumber: "" });
    assert.equal((await row()).chassisNumber, null);
  });

  test("เลขทะเบียนแก้จากเว็บไม่ได้ (ช่องถูกละ ไม่เปลี่ยนค่า)", async () => {
    await patch(C.root, { plateNumber: "เว็บแก้", label: "รถ 1" });
    const d = await row();
    assert.equal(d.plateNumber, "2ขค 5678");
    assert.equal(d.label, "รถ 1");
  });

  test("ผู้ดูแลโครงการอื่นแก้เครื่อง CU ไม่ได้", async () => {
    assert.equal((await patch(C.pa, { chassisNumber: "ABC" })).status, 404);
  });
});

describe("แอปดึงข้อมูลรถ (AD-179)", () => {
  const vehicle = (key?: string) => app.request("/api/station/device/vehicle", { headers: { "x-api-key": apiKey, ...(key !== undefined ? { "x-device-key": key } : {}) } });
  const patch = (body: unknown) =>
    app.request(`/api/admin/app-installs/${reg.device_id}`, { method: "PATCH", headers: { cookie: C.root, "content-type": "application/json" }, body: JSON.stringify(body) });

  test("device/state ส่ง chassis_number คู่กับ plate_number (ยังไม่กรอก = null)", async () => {
    const before = await state();
    assert.equal(before.chassis_number, null);
    await patch({ chassisNumber: "mr0fz29g001234567" });
    const after = await state();
    assert.deepEqual([after.plate_number, after.chassis_number], ["2ขค 5678", "MR0FZ29G001234567"]);
  });

  test("device/vehicle → { plate_number, chassis_number, out_of_service } · private, no-cache · ไม่แตะ last_seen หรือค่าอื่น", async () => {
    const before = await row();
    const r = await vehicle(KEY);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "private, no-cache");
    assert.deepEqual(await r.json(), { plate_number: "2ขค 5678", chassis_number: "MR0FZ29G001234567", out_of_service: false });
    assert.deepEqual(await row(), before);
  });

  test("ไม่มี key / key สั้น → 401 unauthorized · key ไม่รู้จัก → 401 unregistered · ปิดใช้ → 403", async () => {
    assert.equal((await vehicle()).status, 401);
    assert.equal((await vehicle("short")).status, 401);
    const r = await vehicle("x".repeat(40));
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as { error: string }).error, "unregistered");
    await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, reg.device_id));
    const d = await vehicle(KEY);
    assert.equal(d.status, 403);
    assert.equal(((await d.json()) as { error: string }).error, "disabled");
    await db.update(s.appInstalls).set({ disabledAt: null }).where(eq(s.appInstalls.id, reg.device_id));
  });
});
