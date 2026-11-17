// workflow สถานะแคมเปญ (AD-109) — ใครกดอะไรได้, ส่งขออนุมัติต้องครบ, อนุมัติโฆษณาสร้างรายการรอโครงการ, ผลต่อ manifest
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { buildManifest } = await import("../src/server/manifest");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.projectSettings).values({ projectCode: "KU", requireAdApproval: false }); // CU ไม่มีแถว = ค่าเริ่มต้นต้องอนุมัติ
await db.insert(s.categories).values({ code: "food", nameTh: "อาหาร" });
const [adv] = await db.insert(s.advertisers).values({ name: "Acme" }).returning();
await db.insert(s.users).values(
  ["super_admin", "sales", "ad_approver", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })),
);
const [m] = await db.insert(s.mediaAssets).values({ r2Key: "k", kind: "video", mime: "video/mp4", originalName: "a", bytes: 1, sha256: "a".repeat(64) }).returning();
const [signCU] = await db.insert(s.devices).values({ code: "S-CU", type: "smart_sign", projectCode: "CU", keyHash: "a" }).returning();
const [signKU] = await db.insert(s.devices).values({ code: "S-KU", type: "smart_sign", projectCode: "KU", keyHash: "b" }).returning();

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const C = { root: await cookieFor("super_admin"), sales: await cookieFor("sales"), approver: await cookieFor("ad_approver"), pa: await cookieFor("project_admin") };
const id = (await api("/api/admin/campaigns", "POST", C.sales, { name: "โฆษณา", kind: "network_ad", advertiserId: adv.id, categoryCode: "food", startDate: "2026-01-01" })).body.id;
const go = (cookie: string, action: string, note?: string) => api(`/api/admin/campaigns/${id}/transition`, "POST", cookie, { action, note });
const status = async () => (await db.select().from(s.campaigns).where(eq(s.campaigns.id, id)))[0].status;

describe("ส่งขออนุมัติ", () => {
  test("ยังไม่มีพื้นที่/สื่อ → ส่งไม่ได้ · สื่อที่ถูกลบ → ส่งไม่ได้", async () => {
    const r = await go(C.sales, "submit");
    assert.equal(r.body.error, "incomplete");
    assert.match(r.body.message, /พื้นที่แสดง และ สื่อ/);
    const [gone] = await db.insert(s.mediaAssets).values({ r2Key: "gone", kind: "video", mime: "video/mp4", originalName: "g", bytes: 1, sha256: "a".repeat(64), deletedAt: new Date() }).returning();
    await api(`/api/admin/campaigns/${id}/targets`, "POST", C.sales, { projectCode: "KU" });
    const [cr] = await db.insert(s.creatives).values({ campaignId: id, channel: "smart_sign", mediaId: gone.id }).returning();
    assert.equal((await go(C.sales, "submit")).body.error, "media_unavailable");
    await db.delete(s.creatives).where(eq(s.creatives.id, cr.id));
  });

  test("ผู้อนุมัติส่งแทนเจ้าของไม่ได้ · เจ้าของส่งได้ → รออนุมัติ · แก้ไม่ได้ระหว่างรอ", async () => {
    await api(`/api/admin/campaigns/${id}/targets`, "POST", C.sales, { projectCode: "CU" });
    await api(`/api/admin/campaigns/${id}/targets`, "POST", C.sales, { projectCode: "KU" });
    await db.insert(s.creatives).values({ campaignId: id, channel: "smart_sign", mediaId: m.id });
    assert.equal((await go(C.approver, "submit")).body.error, "not_allowed");
    assert.equal((await go(C.sales, "submit")).status, 200);
    assert.equal(await status(), "review");
    assert.equal((await api(`/api/admin/campaigns/${id}/targets`, "POST", C.sales, { projectCode: "CU", deviceId: signCU.id })).body.error, "not_editable");
  });
});

describe("อนุมัติ / ปฏิเสธ", () => {
  test("sales อนุมัติเองไม่ได้ · ปฏิเสธต้องมีเหตุผล · ปฏิเสธแล้วเจ้าของเห็นเหตุผลและแก้ได้", async () => {
    assert.equal((await go(C.sales, "approve")).body.error, "not_allowed");
    assert.equal((await go(C.approver, "reject")).body.error, "note_required");
    assert.equal((await go(C.approver, "reject", "ภาพไม่ชัด")).status, 200);
    assert.equal(await status(), "rejected");
    assert.equal((await api(`/api/admin/campaigns/${id}`, "GET", C.sales)).body.campaign.status, "rejected");
    const [row] = await db.select().from(s.campaigns).where(eq(s.campaigns.id, id));
    assert.equal(row.reviewNote, "ภาพไม่ชัด");
    const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));
    assert.ok(logs.some((l: any) => l.action === "reject" && /ภาพไม่ชัด/.test(l.detail)));
  });

  test("ส่งใหม่ → อนุมัติ: สร้างรายการรอทุกโครงการที่ลง · manifest: KU (ไม่ต้องอนุมัติ) เห็น, CU ยังไม่เห็น", async () => {
    assert.equal((await go(C.sales, "submit")).status, 200);
    assert.equal((await go(C.approver, "approve")).status, 200);
    assert.equal(await status(), "approved");
    const approvals = await db.select().from(s.campaignProjectApprovals).where(eq(s.campaignProjectApprovals.campaignId, id));
    assert.deepEqual(approvals.map((a: any) => [a.projectCode, a.status]).sort(), [["CU", "pending"], ["KU", "pending"]]);
    assert.equal((await buildManifest(db, signKU)).manifest.items.length, 1);
    assert.equal((await buildManifest(db, signCU)).manifest.items.length, 0);
  });

  test("โครงการเปิด 'ต้องอนุมัติ' ทีหลัง → โฆษณาหยุดขึ้น แต่มีรายการให้กดอนุมัติ (ไม่ค้าง)", async () => {
    await db.update(s.projectSettings).set({ requireAdApproval: true }).where(eq(s.projectSettings.projectCode, "KU"));
    assert.equal((await buildManifest(db, signKU)).manifest.items.length, 0);
    const { listApprovals } = await import("../src/server/routes/admin-approvals");
    const rootUser = { id: "x", displayName: "r", email: "r", role: "super_admin" as const, projectCodes: null, mustChangePassword: false };
    assert.ok((await listApprovals(rootUser)).some((a) => a.projectCode === "KU" && a.status === "pending"));
    assert.equal((await api(`/api/admin/approvals/${id}/KU`, "POST", C.root, { decision: "approved" })).status, 200);
    assert.equal((await buildManifest(db, signKU)).manifest.items.length, 1);
    await db.update(s.projectSettings).set({ requireAdApproval: false }).where(eq(s.projectSettings.projectCode, "KU"));
    assert.ok(!(await listApprovals(rootUser)).some((a) => a.projectCode === "KU"), "โครงการที่ปิดการอนุมัติไม่ขึ้นในกล่อง");
  });

  test("กดซ้ำ/สถานะไม่ตรง → not_allowed", async () => {
    assert.equal((await go(C.approver, "approve")).body.error, "not_allowed");
    assert.equal((await go(C.sales, "withdraw")).body.error, "not_allowed");
  });
});

describe("หยุด / เล่นต่อ / จบ", () => {
  test("เจ้าของหยุดได้แต่เล่นต่อเองไม่ได้ · ผู้อนุมัติเล่นต่อได้ · หยุดแล้ว manifest ไม่เห็น", async () => {
    assert.equal((await go(C.sales, "pause")).status, 200);
    assert.equal((await buildManifest(db, signKU)).manifest.items.length, 0);
    assert.equal((await go(C.sales, "resume")).body.error, "not_allowed");
    assert.equal((await go(C.approver, "resume")).status, 200);
    assert.equal((await buildManifest(db, signKU)).manifest.items.length, 1);
  });

  test("จบแล้วทำอะไรต่อไม่ได้ · project_admin ที่ไม่เกี่ยวข้องมองไม่เห็นแคมเปญ", async () => {
    assert.equal((await go(C.sales, "end")).status, 200);
    for (const a of ["resume", "pause", "submit", "approve"]) assert.equal((await go(C.root, a)).body.error, "not_allowed", a);
    assert.equal((await go(C.pa, "pause")).status, 404);
  });
});
