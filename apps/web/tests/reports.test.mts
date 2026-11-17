// รายงาน PoP (AD-401) — play log → rollup → play_daily → รายงานตามกลุ่ม · สิทธิ์ตามโครงการ · CSV
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { createHash } from "crypto";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { rollupPlays } = await import("../src/server/jobs");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
const users = await db
  .insert(s.users)
  .values(["sales", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[1].id, projectCode: "CU" });
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const [cu1] = await db.insert(s.devices).values({ code: "CU-1", type: "smart_sign", projectCode: "CU", keyHash: sha("cu1-key-000000000000000") }).returning();
const [ku1] = await db.insert(s.devices).values({ code: "KU-1", type: "smart_sign", projectCode: "KU", keyHash: sha("ku1-key-000000000000000") }).returning();
const [camp] = await db.insert(s.campaigns).values({ name: "=SUM(A1) ทดสอบ", kind: "system", status: "approved", startsAt: new Date(Date.now() - 5 * 86400e3) }).returning();
for (const p of ["CU", "KU"]) await db.insert(s.campaignTargets).values({ campaignId: camp.id, projectCode: p });
const [cr] = await db.insert(s.creatives).values({ campaignId: camp.id, channel: "smart_sign", text: "x" }).returning();

// อุปกรณ์ส่ง log ผ่าน API จริง: CU-1 เล่น 3 ครั้ง (จบ 2) เมื่อวาน · KU-1 เล่น 1 ครั้งวันนี้
const yesterday = new Date(Date.now() - 86400e3);
const send = (key: string, logs: object[]) =>
  app.request("/api/device/play-logs", { method: "POST", headers: { "x-device-key": key, "content-type": "application/json" }, body: JSON.stringify({ logs }) });
const log = (id: string, at: Date, completed: boolean, ms: number) => ({ clientLogId: id, creativeId: cr.id, startedAt: at.toISOString(), playedMs: ms, completed });
await send("cu1-key-000000000000000", [log("a", yesterday, true, 30000), log("b", yesterday, true, 30000), log("c", yesterday, false, 5000)]);
await send("ku1-key-000000000000000", [log("a", new Date(), true, 30000)]);
await rollupPlays();

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const C = { sales: await cookieFor("sales"), pa: await cookieFor("project_admin") };
const bkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const range = `from=${bkk(new Date(Date.now() - 3 * 86400e3))}&to=${bkk(new Date())}`;
const report = async (cookie: string, qs: string) => {
  const res = await app.request(`/api/admin/reports/plays?${qs}`, { headers: { cookie } });
  return { status: res.status, body: await res.json() };
};

test("แยกตามแคมเปญ: รวมทุกอุปกรณ์ · เวลาเป็นวินาที", async () => {
  const r = await report(C.sales, range);
  assert.deepEqual(r.body.rows.map((x: any) => [x.plays, x.completedPlays, x.totalSeconds, x.devices]), [[4, 3, 95, 2]]);
});

test("แยกตามอุปกรณ์ / วัน / โครงการ", async () => {
  const dev = (await report(C.sales, `${range}&groupBy=device`)).body.rows;
  assert.deepEqual(dev.map((x: any) => [x.label, x.sub, x.plays]), [["CU-1", "จุฬา", 3], ["KU-1", "เกษตร", 1]]);
  const day = (await report(C.sales, `${range}&groupBy=day`)).body.rows;
  assert.deepEqual(day.map((x: any) => [x.label, x.plays]), [[bkk(yesterday), 3], [bkk(new Date()), 1]]);
  const proj = (await report(C.sales, `${range}&groupBy=project&projectCode=KU`)).body.rows;
  assert.deepEqual(proj.map((x: any) => [x.label, x.plays]), [["เกษตร", 1]]);
});

test("project_admin เห็นเฉพาะอุปกรณ์ในโครงการตัวเอง · ขอโครงการอื่น → 404", async () => {
  const r = await report(C.pa, `${range}&groupBy=device`);
  assert.deepEqual(r.body.rows.map((x: any) => x.label), ["CU-1"]);
  assert.equal((await report(C.pa, `${range}&projectCode=KU`)).status, 404);
});

test("rollup ไม่ขึ้นกับ timezone ของ session: log ตอนเช้าของวัน D-2 (เวลาไทย) ยังถูกนับเมื่อ session เป็น UTC", async () => {
  await db.execute((await import("drizzle-orm")).sql`set time zone 'UTC'`);
  const d2 = bkk(new Date(Date.now() - 2 * 86400e3));
  const morning = new Date(`${d2}T08:00:00+07:00`);
  await send("cu1-key-000000000000000", [log("early", morning, true, 30000)]);
  await rollupPlays();
  const day = (await report(C.sales, `from=${d2}&to=${d2}&groupBy=day`)).body.rows;
  assert.deepEqual(day.map((x: any) => [x.label, x.plays]), [[d2, 1]]);
});

test("ช่วงวันที่ผิด → 400", async () => {
  assert.equal((await report(C.sales, "from=2026-12-31&to=2026-01-01")).status, 400);
  assert.equal((await report(C.sales, "from=2024-01-01&to=2026-01-01")).status, 400);
});

test("CSV: UTF-8 BOM, หัวตารางภาษาไทย, กันสูตร Excel", async () => {
  const res = await app.request(`/api/admin/reports/plays?${range}&format=csv`, { headers: { cookie: C.sales } });
  assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(res.headers.get("content-disposition") ?? "", /attachment; filename="pop-campaign-/);
  // res.text() ตัด BOM ทิ้งให้ — อ่านเป็น byte เพื่อตรวจว่ามีจริง
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const [head, row] = new TextDecoder().decode(bytes).trim().split("\r\n");
  assert.match(head, /^แคมเปญ,รายละเอียด,จำนวนครั้งที่เล่น/);
  assert.ok(row.startsWith("'=SUM(A1) ทดสอบ,system,5,4,125,2"), row); // รวม log ของ test timezone
});
