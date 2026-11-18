// ตั้งค่าโครงการ (AD-102) — สิทธิ์ตามโครงการ, หมวดที่ห้าม, ผลต่อ manifest
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { buildManifest } = await import("../src/server/manifest");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.routeRefs).values({ routeId: 1, projectCode: "CU", name: "สาย 1" });
await db.insert(s.categories).values([{ code: "alcohol", nameTh: "เหล้า" }, { code: "food", nameTh: "อาหาร" }]);
const [, pa] = await db
  .insert(s.users)
  .values([
    { email: "root@evthai.com", displayName: "Root", passwordHash: hash, role: "super_admin" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
    { email: "sales@evthai.com", displayName: "Sales", passwordHash: hash, role: "sales" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });

const cookieFor = async (email: string) => {
  const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  return res.headers.get("set-cookie")?.split(";")[0] ?? "";
};
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const root = await cookieFor("root@evthai.com");
const paC = await cookieFor("pa@evthai.com");
const settings = { requireAdApproval: false, prSharePercent: 40, blockedCategories: ["alcohol"] };

test("ค่าเริ่มต้น: ต้องอนุมัติ = เปิด (D-4), สัดส่วน 30%, ไม่ห้ามหมวดไหน", async () => {
  const r = await api("/api/admin/projects", "GET", root);
  const cu = r.body.projects.find((p: any) => p.code === "CU");
  assert.equal(cu.requireAdApproval, true);
  assert.equal(cu.prSharePercent, 30);
  assert.deepEqual(cu.blockedCategories, []);
  assert.equal(cu.routes, 1);
});

test("project_admin เห็น/แก้เฉพาะโครงการที่ดูแล · sales เข้าไม่ได้", async () => {
  assert.deepEqual((await api("/api/admin/projects", "GET", paC)).body.projects.map((p: any) => p.code), ["CU"]);
  assert.equal((await api("/api/admin/projects/KU/settings", "PUT", paC, settings)).status, 404);
  assert.equal((await api("/api/admin/projects", "GET", await cookieFor("sales@evthai.com"))).status, 403);
});

test("ค่าผิด → 400: สัดส่วนเกิน 100 / หมวดที่ไม่มี", async () => {
  assert.equal((await api("/api/admin/projects/CU/settings", "PUT", paC, { ...settings, prSharePercent: 101 })).status, 400);
  const r = await api("/api/admin/projects/CU/settings", "PUT", paC, { ...settings, blockedCategories: ["nope"] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nope/);
  assert.equal((await api("/api/admin/projects/ZZ/settings", "PUT", root, settings)).status, 404);
});

test("บันทึกแล้วอ่านกลับได้ · แก้ซ้ำแทนที่ทั้งชุด · audit บอกสิ่งที่เปลี่ยน", async () => {
  assert.equal((await api("/api/admin/projects/CU/settings", "PUT", paC, settings)).status, 200);
  let cu = (await api("/api/admin/projects", "GET", paC)).body.projects[0];
  assert.deepEqual([cu.requireAdApproval, cu.prSharePercent, cu.blockedCategories], [false, 40, ["alcohol"]]);
  await api("/api/admin/projects/CU/settings", "PUT", paC, { ...settings, blockedCategories: ["food"] });
  cu = (await api("/api/admin/projects", "GET", paC)).body.projects[0];
  assert.deepEqual(cu.blockedCategories, ["food"]);
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "project"));
  assert.equal(logs.length, 2);
  assert.match(logs[0].detail, /40%/);
  assert.match(logs[1].detail, /food/);
});

test("ผู้ดูแลโครงการ (AD-119): super_admin เพิ่ม/ลบด้วย username · project_admin จัดการไม่ได้ · มีผลกับสิทธิ์ทันที", async () => {
  assert.equal((await api("/api/admin/projects/CU/admins", "POST", paC, { username: "newbie" })).status, 403);
  assert.equal((await api("/api/admin/projects/CU/admins", "POST", root, { username: "bad name!" })).status, 400);
  assert.equal((await api("/api/admin/projects/ZZ/admins", "POST", root, { username: "newbie" })).status, 404);
  assert.equal((await api("/api/admin/projects/KU/admins", "POST", root, { username: "NewBie" })).status, 200);
  const [nb] = await db.select().from(s.users).where(eq(s.users.evtUsername, "newbie"));
  assert.deepEqual([nb.role, nb.passwordHash], ["project_admin", null], "สร้างแถวรอไว้ — role จริงมาจาก evt-office ตอน login");
  const ku = (await api("/api/admin/projects", "GET", root)).body.projects.find((p: any) => p.code === "KU");
  assert.deepEqual(ku.admins, ["newbie"]);
  // ผู้ใช้ PA (เดิมดูแล CU) ถูกเพิ่ม KU ด้วย username → เห็น 2 โครงการทันที แล้วลบออก → เหลือ CU
  await db.update(s.users).set({ evtUsername: "pa" }).where(eq(s.users.id, pa.id));
  await api("/api/admin/projects/KU/admins", "POST", root, { username: "pa" });
  assert.deepEqual((await api("/api/admin/projects", "GET", paC)).body.projects.map((p: any) => p.code).sort(), ["CU", "KU"]);
  assert.equal((await app.request("/api/admin/projects/KU/admins/pa", { method: "DELETE", headers: { cookie: root } })).status, 200);
  assert.deepEqual((await api("/api/admin/projects", "GET", paC)).body.projects.map((p: any) => p.code), ["CU"]);
});

test("ผลต่อ manifest: หมวดที่ห้ามตก · ปิดการอนุมัติแล้ว network_ad ขึ้นได้", async () => {
  const [m] = await db.insert(s.mediaAssets).values({ r2Key: "k", kind: "video", mime: "video/mp4", originalName: "a", bytes: 1, sha256: "a".repeat(64) }).returning();
  const mk = async (name: string, categoryCode: string) => {
    const [c] = await db.insert(s.campaigns).values({ name, kind: "network_ad", categoryCode, status: "approved", startsAt: new Date(Date.now() - 1000) }).returning();
    await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU" });
    await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId: m.id });
    return c;
  };
  const ok = await mk("เหล้า", "alcohol");
  await mk("อาหาร", "food");
  const [dev] = await db.insert(s.devices).values({ code: "S1", type: "smart_sign", projectCode: "CU", keyHash: "h" }).returning();
  const items = (await buildManifest(db, dev)).manifest.items;
  assert.deepEqual(items.map((i) => i.campaignId), [ok.id]); // food ถูกห้าม · alcohol ไม่ต้องรออนุมัติแล้ว
});

test("ค้นหาโครงการจากชื่อหรือรหัส (AD-133)", async () => {
  const { matchesProject } = await import("../src/app/(admin)/projects/search");
  const cu = { code: "CU", name: "โครงการจุฬาลงกรณ์มหาวิทยาลัย" };
  assert.ok(matchesProject(cu, ""));
  assert.ok(matchesProject(cu, "  cu "));
  assert.ok(matchesProject(cu, "จุฬา"));
  assert.ok(!matchesProject(cu, "ธรรมศาสตร์"));
  assert.ok(matchesProject({ code: "TU_RG", name: "โครงการ ธรรมศาสตร์ รังสิต" }, "tu_"));
});
