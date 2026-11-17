// แคมเปญ CRUD (AD-106) — สิทธิ์ตาม role/โครงการ, ตรวจข้อมูล, วันที่เวลาไทย, แก้/ลบตามสถานะ
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.categories).values([{ code: "food", nameTh: "อาหาร" }]);
const [adv] = await db.insert(s.advertisers).values({ name: "Acme" }).returning();
const [offAdv] = await db.insert(s.advertisers).values({ name: "Old", active: false }).returning();
const users = await db
  .insert(s.users)
  .values(
    ["super_admin", "sales", "project_admin", "ad_approver"].map((role) => ({
      email: `${role}@evthai.com`,
      displayName: role,
      passwordHash: hash,
      role: role as any,
    })),
  )
  .returning();
await db.insert(s.userProjects).values({ userId: users[2].id, projectCode: "CU" });

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const C = { root: await cookieFor("super_admin"), sales: await cookieFor("sales"), pa: await cookieFor("project_admin"), approver: await cookieFor("ad_approver") };

const ad = { name: "โฆษณาอาหาร", kind: "network_ad", advertiserId: adv.id, categoryCode: "food", startDate: "2026-12-01", endDate: "2026-12-31" };
const pr = { name: "แนะนำโครงการ", kind: "project_pr", ownerProjectCode: "CU", startDate: "2026-12-01" };

describe("สร้าง", () => {
  test("sales สร้างโฆษณาได้ → เป็นร่าง · วันที่แปลงเป็นเวลาไทย (สิ้นสุด = 00:00 ของวันถัดไป)", async () => {
    const r = await api("/api/admin/campaigns", "POST", C.sales, ad);
    assert.equal(r.status, 201);
    const [row] = await db.select().from(s.campaigns).where(eq(s.campaigns.id, r.body.id));
    assert.equal(row.status, "draft");
    assert.equal(row.startsAt.toISOString(), "2026-11-30T17:00:00.000Z");
    assert.equal(row.endsAt.toISOString(), "2026-12-31T17:00:00.000Z");
    const back = (await api(`/api/admin/campaigns/${r.body.id}`, "GET", C.sales)).body.campaign;
    assert.deepEqual([back.startDate, back.endDate, back.daysOfWeek], ["2026-12-01", "2026-12-31", 127]);
  });

  test("สิทธิ์ตาม role: sales สร้าง PR/ระบบไม่ได้ · project_admin สร้างได้เฉพาะ PR โครงการตัวเอง · ad_approver สร้างไม่ได้", async () => {
    assert.equal((await api("/api/admin/campaigns", "POST", C.sales, pr)).status, 400);
    assert.equal((await api("/api/admin/campaigns", "POST", C.sales, { name: "x", kind: "system", startDate: "2026-12-01" })).status, 400);
    assert.equal((await api("/api/admin/campaigns", "POST", C.pa, pr)).status, 201);
    assert.equal((await api("/api/admin/campaigns", "POST", C.pa, { ...pr, ownerProjectCode: "KU" })).status, 400);
    assert.equal((await api("/api/admin/campaigns", "POST", C.pa, ad)).status, 400);
    assert.equal((await api("/api/admin/campaigns", "POST", C.approver, ad)).status, 400);
    assert.equal((await api("/api/admin/campaigns", "POST", C.root, { name: "ประกาศ", kind: "system", startDate: "2026-12-01" })).status, 201);
  });

  test("ตรวจข้อมูล: โฆษณาต้องมีผู้ลงโฆษณา+หมวด · วันสิ้นสุดก่อนวันเริ่ม · เวลาไม่ครบคู่/ข้ามเที่ยงคืน · ผู้ลงโฆษณาที่ปิดใช้", async () => {
    const bad = async (body: object, re: RegExp) => {
      const r = await api("/api/admin/campaigns", "POST", C.sales, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.body.message, re);
    };
    await bad({ ...ad, advertiserId: null }, /ผู้ลงโฆษณา/);
    await bad({ ...ad, categoryCode: null }, /หมวด/);
    await bad({ ...ad, endDate: "2026-11-30" }, /วันสิ้นสุด/);
    await bad({ ...ad, dailyStart: "08:00" }, /คู่กัน/);
    await bad({ ...ad, dailyStart: "22:00", dailyEnd: "02:00" }, /เที่ยงคืน/);
    await bad({ ...ad, daysOfWeek: 0 }, /./);
    await bad({ ...ad, geofenceRadiusM: 10 }, /./);
    await bad({ ...ad, advertiserId: offAdv.id }, /ปิดใช้/);
  });
});

describe("เห็น / แก้ / ลบ", () => {
  test("project_admin เห็น PR ของตัวเอง + แคมเปญที่ลงโครงการตัวเอง · ไม่เห็นโฆษณาที่ไม่ได้ลง CU", async () => {
    const list = async () => (await api("/api/admin/campaigns", "GET", C.pa)).body.campaigns.map((c: any) => c.name).sort();
    assert.deepEqual(await list(), ["แนะนำโครงการ"]);
    const [c] = await db.select().from(s.campaigns).where(eq(s.campaigns.name, "โฆษณาอาหาร"));
    await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU" });
    assert.deepEqual(await list(), ["แนะนำโครงการ", "โฆษณาอาหาร"]);
    const item = (await api("/api/admin/campaigns", "GET", C.pa)).body.campaigns.find((x: any) => x.name === "โฆษณาอาหาร");
    assert.equal(item.canEdit, false);
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "PUT", C.pa, ad)).status, 403);
  });

  test("แก้ร่างได้ + audit บอกช่องที่แก้ · เปลี่ยนประเภทไม่ได้", async () => {
    const [c] = await db.select().from(s.campaigns).where(eq(s.campaigns.name, "โฆษณาอาหาร"));
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "PUT", C.sales, { ...ad, maxPlaysPerHour: 6, dailyStart: "07:00", dailyEnd: "19:00" })).status, 200);
    const [log] = (await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, c.id))).filter((l: any) => l.action === "update");
    assert.match(log.detail, /maxPlaysPerHour/);
    assert.match(log.detail, /dailyStart/);
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "PUT", C.root, { ...ad, kind: "system", advertiserId: null })).body.error, "kind_locked");
  });

  test("สถานะอื่นนอกจากร่าง/ถูกปฏิเสธ แก้ไม่ได้ · ลบได้เฉพาะร่าง", async () => {
    const [c] = await db.select().from(s.campaigns).where(eq(s.campaigns.name, "โฆษณาอาหาร"));
    await db.update(s.campaigns).set({ status: "approved" }).where(eq(s.campaigns.id, c.id));
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "PUT", C.sales, ad)).body.error, "not_editable");
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "DELETE", C.sales)).body.error, "not_deletable");
    await db.update(s.campaigns).set({ status: "rejected" }).where(eq(s.campaigns.id, c.id));
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "PUT", C.sales, ad)).status, 200);
    await db.update(s.campaigns).set({ status: "draft" }).where(eq(s.campaigns.id, c.id));
    assert.equal((await api(`/api/admin/campaigns/${c.id}`, "DELETE", C.sales)).status, 200);
    assert.equal((await db.select().from(s.campaigns).where(eq(s.campaigns.id, c.id))).length, 0);
  });

  test("ad_approver เห็นทั้งหมดแต่แก้ไม่ได้", async () => {
    const list = (await api("/api/admin/campaigns", "GET", C.approver)).body.campaigns;
    assert.ok(list.length >= 2);
    assert.ok(list.every((c: any) => c.canEdit === false));
  });
});
