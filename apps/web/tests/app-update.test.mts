// อัปเดตแอปจากเว็บ (AD-169): แอปรายงานสถานะอัปเดตมากับ device/state · สั่งอัปเดตต่อเครื่อง/ทุกเครื่องที่ยังเก่า · สิทธิ์ · audit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { desc, eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { isOutdated } = await import("../src/server/app-version");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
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
const register = async (id: string, version: string) =>
  (await (
    await app.request("/api/station/devices/register", {
      method: "POST",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ install_id: id, app_version: version, model: "Galaxy A07" }),
    })
  ).json()) as { device_id: string; device_key: string };
// เครื่องเก่า 1.0.2 (ไม่ส่งสถานะ) · เครื่องใหม่ 1.0.5 (28) ส่งสถานะ · เครื่องที่ได้ล่าสุดแล้ว
const old = await register("11111111-0000-4000-8000-000000000001", "1.0.2");
const fresh = await register("11111111-0000-4000-8000-000000000002", "1.0.5");
const done = await register("11111111-0000-4000-8000-000000000003", "1.0.6");
await db.update(s.appInstalls).set({ projectCode: "CU" });
const state = (key: string, headers: Record<string, string> = {}) =>
  app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": key, ...headers } });
const row = async (id: string) => (await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, id)))[0];
const post = (path: string, cookie = C.root) => app.request(`/api/admin/app-installs${path}`, { method: "POST", headers: { cookie } });

describe("เทียบเวอร์ชัน", () => {
  test("ใช้ versionCode ถ้ามี ไม่งั้นเทียบชื่อ · ไม่มีเวอร์ชันให้ติดตั้ง = ไม่เก่า", () => {
    const latest = { versionCode: 29, versionName: "1.0.6" };
    assert.equal(isOutdated({ appVersion: "1.0.5", appVersionCode: 28 }, latest), true);
    assert.equal(isOutdated({ appVersion: "1.0.6", appVersionCode: 29 }, latest), false);
    assert.equal(isOutdated({ appVersion: "9.9", appVersionCode: 30 }, latest), false, "ใหม่กว่าที่ปล่อย (ทดสอบ)");
    assert.equal(isOutdated({ appVersion: "1.0.2", appVersionCode: null }, latest), true);
    assert.equal(isOutdated({ appVersion: "1.0.6", appVersionCode: null }, latest), false);
    assert.equal(isOutdated({ appVersion: null, appVersionCode: null }, latest), false);
    assert.equal(isOutdated({ appVersion: "1.0.2", appVersionCode: null }, null), false);
  });
});

describe("แอปรายงานสถานะอัปเดต", () => {
  test("ส่งมากับ device/state: versionCode · Device Owner · รอติดตั้ง · ข้อผิดพลาด (ถอดรหัส URL, ตัด 200 ตัว)", async () => {
    const r = await state(fresh.device_key, {
      "x-app-version-code": "28",
      "x-device-owner": "false",
      "x-update-ready": "29",
      "x-update-error": encodeURIComponent("ติดตั้งไม่สำเร็จ: INSTALL_FAILED " + "x".repeat(300)),
    });
    assert.equal(r.status, 200);
    const d = await row(fresh.device_id);
    assert.deepEqual([d.appVersionCode, d.deviceOwner, d.updateReadyCode], [28, false, 29]);
    assert.equal(d.updateError!.length, 200);
    assert.match(d.updateError!, /^ติดตั้งไม่สำเร็จ: INSTALL_FAILED/);
    assert.ok(d.updateReportedAt);

    // ติดตั้งสำเร็จแล้ว: ไม่มีรอ ไม่มี error → ล้างค่า
    await state(fresh.device_key, { "x-app-version-code": "28", "x-device-owner": "true", "x-update-ready": "", "x-update-error": "" });
    const e = await row(fresh.device_id);
    assert.deepEqual([e.deviceOwner, e.updateReadyCode, e.updateError], [true, null, null]);
  });

  test("แอปเก่าไม่ส่ง x-app-version-code → ไม่แตะค่าเดิม · versionCode ผิดรูป → ไม่บันทึก", async () => {
    await state(fresh.device_key, { "x-update-ready": "99" });
    assert.equal((await row(fresh.device_id)).updateReadyCode, null);
    await state(fresh.device_key, { "x-app-version-code": "abc", "x-update-ready": "99" });
    assert.equal((await row(fresh.device_id)).updateReadyCode, null);
    await state(old.device_key);
    assert.equal((await row(old.device_id)).appVersionCode, null);
  });
});

describe("สั่งอัปเดตแอปจากเว็บ", () => {
  test("ยังไม่มีเวอร์ชันให้ติดตั้ง → 409", async () => {
    assert.equal((await post("/update-app")).status, 409);
    assert.equal((await post(`/${old.device_id}/update-app`)).status, 409);
  });

  test("ทุกเครื่อง = เฉพาะเครื่องที่ยังเก่า · device/state ส่ง app_update_at · audit", async () => {
    await db.insert(s.appReleases).values({ versionCode: 29, versionName: "1.0.6", r2Key: "apk/29.apk", bytes: 10, sha256: "a".repeat(64) });
    await state(done.device_key, { "x-app-version-code": "29" });
    const r = await post("/update-app");
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, count: 2, versionName: "1.0.6" });
    assert.ok((await row(old.device_id)).appUpdateAt);
    assert.ok((await row(fresh.device_id)).appUpdateAt);
    assert.equal((await row(done.device_id)).appUpdateAt, null, "ได้ล่าสุดแล้ว ไม่ต้องสั่ง");
    const body = (await (await state(old.device_key)).json()) as { app_update_at: string | null };
    assert.equal(body.app_update_at, (await row(old.device_id)).appUpdateAt!.toISOString());
    const [a] = await db.select().from(s.auditLogs).orderBy(desc(s.auditLogs.id)).limit(1);
    assert.equal(a.detail, "สั่งอัปเดตแอปเป็น 1.0.6 (29) 2 เครื่อง");
  });

  test("ต่อเครื่อง · เครื่องปิดใช้ไม่ถูกนับในทุกเครื่อง · ผู้ดูแลโครงการอื่นสั่งเครื่อง CU ไม่ได้", async () => {
    const before = (await row(old.device_id)).appUpdateAt!;
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await post(`/${old.device_id}/update-app`)).status, 200);
    assert.ok((await row(old.device_id)).appUpdateAt! > before);

    await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, fresh.device_id));
    assert.equal(((await (await post("/update-app")).json()) as { count: number }).count, 1);
    await db.update(s.appInstalls).set({ disabledAt: null }).where(eq(s.appInstalls.id, fresh.device_id));

    assert.equal((await post(`/${old.device_id}/update-app`, C.pa)).status, 404);
    assert.equal(((await (await post("/update-app", C.pa)).json()) as { count: number }).count, 0);
  });

  test("รายการเครื่องมีสถานะอัปเดต", async () => {
    const { installs } = (await (await app.request("/api/admin/app-installs", { headers: { cookie: C.root } })).json()) as { installs: Record<string, unknown>[] };
    const f = installs.find((x) => x.id === fresh.device_id)!;
    assert.deepEqual([f.appVersionCode, f.deviceOwner, typeof f.appUpdateAt], [28, true, "string"]);
  });
});
