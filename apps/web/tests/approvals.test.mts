// กล่องอนุมัติของโครงการ (AD-110) — เห็นเฉพาะโครงการตัวเอง, ปฏิเสธต้องมีเหตุผล, เปลี่ยนใจได้, ผลต่อ manifest, ดูตัวอย่างสื่อ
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
await db.insert(s.categories).values({ code: "food", nameTh: "อาหาร" });
const [adv] = await db.insert(s.advertisers).values({ name: "Acme" }).returning();
const users = await db
  .insert(s.users)
  .values(["super_admin", "sales", "ad_approver", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[3].id, projectCode: "CU" });
const [m] = await db.insert(s.mediaAssets).values({ r2Key: "ad.mp4", kind: "video", mime: "video/mp4", originalName: "ad.mp4", bytes: 1, sha256: "a".repeat(64), uploadedBy: users[1].id, advertiserId: adv.id }).returning();
const [signCU] = await db.insert(s.devices).values({ code: "S-CU", type: "smart_sign", projectCode: "CU", keyHash: "a" }).returning();

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: res.status === 302 ? null : await res.json() };
};
const C = { sales: await cookieFor("sales"), approver: await cookieFor("ad_approver"), pa: await cookieFor("project_admin") };

// โฆษณาลง CU + KU → EVT อนุมัติ → รอทั้งสองโครงการ (ค่าเริ่มต้นต้องอนุมัติ)
const id = (await api("/api/admin/campaigns", "POST", C.sales, { name: "โฆษณาอาหาร", kind: "network_ad", advertiserId: adv.id, categoryCode: "food", startDate: "2026-01-01" })).body.id;
for (const p of ["CU", "KU"]) await api(`/api/admin/campaigns/${id}/targets`, "POST", C.sales, { projectCode: p });
await api(`/api/admin/campaigns/${id}/creatives`, "POST", C.sales, { channel: "smart_sign", mediaId: m.id, text: "ลด 50%" });
await api(`/api/admin/campaigns/${id}/transition`, "POST", C.sales, { action: "submit" });
await api(`/api/admin/campaigns/${id}/transition`, "POST", C.approver, { action: "approve" });

test("project_admin เห็นเฉพาะรายการของโครงการตัวเอง พร้อมสื่อ · sales เข้าไม่ได้", async () => {
  const list = (await api("/api/admin/approvals", "GET", C.pa)).body.approvals;
  assert.deepEqual(list.map((a: any) => [a.projectCode, a.status]), [["CU", "pending"]]);
  assert.equal(list[0].campaign.advertiserName, "Acme");
  assert.equal(list[0].creatives[0].text, "ลด 50%");
  assert.equal((await api("/api/admin/approvals", "GET", C.sales)).status, 403);
});

test("ดูตัวอย่างสื่อของแคมเปญที่รอตัดสินได้ แม้ไม่ได้อัปโหลดเอง · โครงการอื่นไม่ได้", async () => {
  const r = await api(`/api/admin/approvals/${id}/CU/media/${m.id}`, "GET", C.pa);
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location") ?? "", /ad\.mp4/);
  assert.equal((await api(`/api/admin/approvals/${id}/KU/media/${m.id}`, "GET", C.pa)).status, 404);
});

test("ปฏิเสธต้องมีเหตุผล · ตัดสินโครงการอื่นไม่ได้", async () => {
  assert.equal((await api(`/api/admin/approvals/${id}/CU`, "POST", C.pa, { decision: "rejected" })).body.error, "note_required");
  assert.equal((await api(`/api/admin/approvals/${id}/KU`, "POST", C.pa, { decision: "approved" })).status, 404);
});

test("อนุมัติ → ขึ้น manifest ของ CU · ถอนการอนุมัติ → หายไป · audit บันทึก", async () => {
  assert.equal((await buildManifest(db, signCU)).manifest.items.length, 0);
  assert.equal((await api(`/api/admin/approvals/${id}/CU`, "POST", C.pa, { decision: "approved" })).status, 200);
  assert.equal((await buildManifest(db, signCU)).manifest.items.length, 1);
  assert.equal((await api(`/api/admin/approvals/${id}/CU`, "POST", C.pa, { decision: "rejected", note: "ไม่เหมาะกับนิสิต" })).status, 200);
  assert.equal((await buildManifest(db, signCU)).manifest.items.length, 0);
  const logs = (await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id))).filter((l: any) => /โครงการ CU/.test(l.detail ?? ""));
  assert.deepEqual(logs.map((l: any) => l.action), ["approve", "reject"]);
});

test("แคมเปญจบแล้ว → ไม่อยู่ในกล่องและตัดสินไม่ได้", async () => {
  await api(`/api/admin/campaigns/${id}/transition`, "POST", C.approver, { action: "end" });
  assert.equal((await api("/api/admin/approvals", "GET", C.pa)).body.approvals.length, 0);
  assert.equal((await api(`/api/admin/approvals/${id}/CU`, "POST", C.pa, { decision: "approved" })).status, 404);
});
