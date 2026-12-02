// บันทึกการใช้งาน (AD-155–157) — ข้อมูลที่เก็บ, สิทธิ์ตามโครงการ, ตัวกรอง/แบ่งหน้า, CSV, ลบตามอายุ, ผู้ทำที่ไม่ใช่คน
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

process.env.CRON_SECRET = "test-cron-secret-0123456789";
const db = await createTestDb();
const { app } = await import("../src/server/app");
const { audit, diffChanges, sanitizeChanges } = await import("../src/server/audit");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.advertisers).values([{ name: "จุฬา", projectCode: "CU" }, { name: "เกษตร", projectCode: "KU" }]);
const users = await db
  .insert(s.users)
  .values(["super_admin", "sales", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: `ชื่อ ${role}`, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[2].id, projectCode: "CU" });

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text(), headers: res.headers };
};
const C = { root: await cookieFor("super_admin"), sales: await cookieFor("sales"), pa: await cookieFor("project_admin") };
const list = async (cookie: string, qs = "") => (await api(`/api/admin/audit?${qs}`, "GET", cookie)).body as { rows: any[]; nextCursor: number | null };

// แคมเปญของแต่ละโครงการผ่าน API จริง
const prCU = (await api("/api/admin/campaigns", "POST", C.root, { name: "PR จุฬา", kind: "project_pr", ownerProjectCode: "CU", startDate: "2026-12-01" })).body.id as string;
const prKU = (await api("/api/admin/campaigns", "POST", C.root, { name: "PR เกษตร", kind: "project_pr", ownerProjectCode: "KU", startDate: "2026-12-01" })).body.id as string;

describe("สิ่งที่เก็บ", () => {
  test("แก้แคมเปญ → ชื่อรายการ + โครงการ + ค่าเดิม → ค่าใหม่", async () => {
    const r = await api(`/api/admin/campaigns/${prCU}`, "PUT", C.root, { name: "PR จุฬา (แก้)", kind: "project_pr", ownerProjectCode: "CU", startDate: "2026-12-01", dailyStart: "08:00", dailyEnd: "18:00" });
    assert.equal(r.status, 200);
    const [row] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, prCU)).orderBy(sql`id desc`).limit(1);
    assert.equal(row.action, "update");
    assert.equal(row.actorKind, "user");
    assert.equal(row.entityLabel, "PR จุฬา (แก้)");
    assert.equal(row.projectCode, "CU");
    assert.deepEqual(row.changes, { name: ["PR จุฬา", "PR จุฬา (แก้)"], dailyStart: [null, "08:00"], dailyEnd: [null, "18:00"] });
  });

  test("ไม่เก็บฟิลด์ลับแม้เผลอส่งมา · ตัดค่ายาว · ไม่มีอะไรเปลี่ยน = null", () => {
    const c = sanitizeChanges({ password: ["a", "b"], deviceKey: ["x", "y"], apiKey: ["1", "2"], name: ["ก", "x".repeat(400)] });
    assert.deepEqual(Object.keys(c!), ["name"]);
    assert.ok((c!.name[1] as string).length <= 301);
    assert.equal(diffChanges({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }), null);
    assert.deepEqual(diffChanges({ a: 1, b: "x" }, { a: 2 }), { a: [1, 2] });
  });

  test("เครื่องลงทะเบียนเอง / คนขับเลือกเส้นทาง → ผู้ทำเป็น device", async () => {
    const key = (await api("/api/admin/app-keys", "POST", C.root, { label: "แอปทดสอบ" })).body.apiKey as string;
    const reg = await app.request("/api/station/devices/register", {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ install_id: "11111111-2222-4333-8444-555555555555", app_version: "1.0.1", model: "Galaxy A07" }),
    });
    assert.equal(reg.status, 201);
    const { device_id, device_key } = (await reg.json()) as { device_id: string; device_key: string };
    const choice = await app.request("/api/station/device/choice", {
      method: "POST",
      headers: { "x-api-key": key, "x-device-key": device_key, "content-type": "application/json" },
      body: JSON.stringify({ project_code: "CU", route_id: null }),
    });
    assert.equal(choice.status, 200);
    const rows = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, device_id)).orderBy(sql`id`);
    assert.deepEqual(
      rows.map((r: any) => [r.actorKind, r.action, r.userId, r.entityLabel]),
      [
        ["device", "register", null, "Galaxy A07"],
        ["device", "update", null, "Galaxy A07"],
      ],
    );
    assert.equal(rows[1].projectCode, "CU");
    assert.deepEqual(rows[1].changes.assignedProjectCode, [null, "CU"]);
  });
});

describe("สิทธิ์", () => {
  test("sales ไม่มีสิทธิ์ดู", async () => {
    assert.equal((await api("/api/admin/audit", "GET", C.sales)).status, 403);
  });

  test("super_admin เห็นทุกโครงการ · project_admin เห็นเฉพาะโครงการตัวเอง + สิ่งที่ตัวเองทำ", async () => {
    const all = await list(C.root, "entity=campaign");
    assert.ok(all.rows.some((r) => r.entityId === prKU));
    const mine = await list(C.pa);
    assert.ok(mine.rows.some((r) => r.entityId === prCU));
    assert.ok(!mine.rows.some((r) => r.entityId === prKU || r.projectCode === "KU"));
    // login ของตัวเองไม่ผูกโครงการ แต่ต้องเห็น
    assert.ok(mine.rows.some((r) => r.action === "login" && r.userName === "ชื่อ project_admin"));
    assert.ok(!mine.rows.some((r) => r.action === "login" && r.userName === "ชื่อ sales"));
    // ขอโครงการอื่นตรงๆ = ว่าง
    assert.deepEqual((await list(C.pa, "projectCode=KU")).rows, []);
  });

  test("project_admin เห็นแคมเปญที่ลงโครงการตัวเอง แม้แคมเปญไม่ใช่ของโครงการ", async () => {
    const [net] = await db.insert(s.campaigns).values({ name: "โฆษณารวม", kind: "system", startsAt: new Date() }).returning();
    await audit({ userId: users[0].id, action: "update", entity: "campaign", entityId: net.id, label: net.name, detail: "ทดสอบ" });
    assert.ok(!(await list(C.pa)).rows.some((r) => r.entityId === net.id));
    await db.insert(s.campaignTargets).values({ campaignId: net.id, projectCode: "CU" });
    assert.ok((await list(C.pa)).rows.some((r) => r.entityId === net.id));
  });

  test("ไม่มี route แก้/ลบ · บัญชีแอปแก้ตารางไม่ได้ (ตรวจใน migration)", async () => {
    assert.equal((await api("/api/admin/audit/1", "DELETE", C.root)).status, 404);
  });
});

describe("ค้นหา", () => {
  test("ตัวกรอง: การกระทำ / ผู้ทำ / คำค้น / ซ่อนการเข้าระบบ", async () => {
    assert.ok((await list(C.root, "action=login")).rows.every((r) => r.action === "login"));
    assert.ok((await list(C.root, "actor=device")).rows.every((r) => r.actorKind === "device"));
    assert.deepEqual(
      (await list(C.root, `q=${encodeURIComponent("(แก้)")}`)).rows.map((r) => r.entityId),
      [prCU],
    );
    assert.ok(!(await list(C.root, "hideAuth=1")).rows.some((r) => r.entity === "auth"));
    assert.equal((await api("/api/admin/audit?action=nope", "GET", C.root)).status, 400);
  });

  test("ประวัติของรายการรวมรายการลูก (parent_id)", async () => {
    await audit({ userId: users[0].id, action: "create", entity: "creative", entityId: "child-1", parentId: prCU, projectCode: "CU", label: "PR จุฬา" });
    const h = await list(C.root, `entity=campaign&entityId=${prCU}`);
    assert.ok(h.rows.some((r) => r.entity === "creative" && r.entityId === "child-1"));
    assert.ok(h.rows.every((r) => r.entityId === prCU || r.parentId === prCU));
  });

  test("แบ่งหน้าด้วย cursor: ไม่ซ้ำ ไม่ขาด เรียงใหม่ → เก่า", async () => {
    const first = await list(C.root, "limit=3");
    assert.equal(first.rows.length, 3);
    assert.ok(first.nextCursor);
    const second = await list(C.root, `limit=3&cursor=${first.nextCursor}`);
    const ids = [...first.rows, ...second.rows].map((r) => r.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
    assert.equal(new Set(ids).size, ids.length);
  });

  test("ช่วงวันที่ตามเวลาไทย", async () => {
    const [old] = await db.insert(s.auditLogs).values({ action: "update", entity: "project", projectCode: "CU", detail: "เก่า", at: new Date("2026-01-01T23:30:00+07:00") }).returning();
    assert.deepEqual((await list(C.root, "from=2026-01-01&to=2026-01-01")).rows.map((r) => r.id), [old.id]);
    assert.deepEqual((await list(C.root, "from=2026-01-02&to=2026-01-02")).rows, []);
  });
});

describe("ส่งออก / ลบตามอายุ", () => {
  test("CSV: BOM + กันสูตร Excel + การส่งออกถูกบันทึก", async () => {
    await audit({ userId: users[0].id, action: "update", entity: "project", projectCode: "CU", label: "=HYPERLINK(1)", detail: "สูตร" });
    const r = await app.request("/api/admin/audit/export.csv?entity=project", { headers: { cookie: C.root } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /text\/csv/);
    // res.text() ตัด BOM ทิ้ง — ตรวจจาก byte จริง
    const bytes = new Uint8Array(await r.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    assert.ok(text.startsWith("เวลา (ไทย),"));
    assert.ok(text.includes("'=HYPERLINK(1)"));
    const [last] = await db.select().from(s.auditLogs).orderBy(sql`id desc`).limit(1);
    assert.deepEqual([last.action, last.entity, last.userId], ["export", "audit", users[0].id]);
  });

  test("project_admin ส่งออกได้เฉพาะของตัวเอง", async () => {
    const text = (await api("/api/admin/audit/export.csv", "GET", C.pa)).body as string;
    assert.ok(text.includes("PR จุฬา"));
    assert.ok(!text.includes("PR เกษตร"));
    assert.equal((await api("/api/admin/audit/export.csv?projectCode=KU", "GET", C.pa)).status, 404);
  });

  test("ส่งออกรายงาน PoP ก็ถูกบันทึก", async () => {
    await api("/api/admin/reports/plays?from=2026-11-01&to=2026-11-30&format=csv", "GET", C.root);
    const [last] = await db.select().from(s.auditLogs).orderBy(sql`id desc`).limit(1);
    assert.deepEqual([last.action, last.entity], ["export", "report"]);
  });

  test("purge: login เกิน 180 วัน / อื่นๆ เกิน 2 ปี ถูกลบ · ที่เหลืออยู่ครบ · บันทึกว่าระบบลบ", async () => {
    const day = 86400e3;
    const rows = await db
      .insert(s.auditLogs)
      .values([
        { action: "login", entity: "auth", at: new Date(Date.now() - 181 * day) },
        { action: "login", entity: "auth", at: new Date(Date.now() - 179 * day) },
        { action: "update", entity: "campaign", at: new Date(Date.now() - 731 * day) },
        { action: "update", entity: "campaign", at: new Date(Date.now() - 400 * day) },
      ])
      .returning({ id: s.auditLogs.id });
    const res = await app.request("/api/cron/purge", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as any).result.auditLogs, 2);
    const left = (await db.select({ id: s.auditLogs.id }).from(s.auditLogs)).map((r: any) => r.id);
    assert.deepEqual(rows.map((r: any) => left.includes(r.id)), [false, true, false, true]);
    const [last] = await db.select().from(s.auditLogs).orderBy(sql`id desc`).limit(1);
    assert.deepEqual([last.actorKind, last.entity, last.userId], ["system", "audit", null]);
  });

  test("ฟังก์ชันลบไม่ยอมอายุสั้นผิดปกติ", async () => {
    await assert.rejects(db.execute(sql`select purge_audit_logs(1, 1)`));
  });
});
