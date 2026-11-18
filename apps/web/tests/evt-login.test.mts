// login ด้วยบัญชี evt-office (AD-117) + บทบาทจากเมนูย่อยใน evt-office (AD-119) — stub evtOffice (ไม่ต่อ portal จริง)
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
process.env.EVT_OFFICE_API_URL = "https://api.evt.test";
const { app } = await import("../src/server/app");
const { evtOffice, roleFromEvtOffice } = await import("../src/server/evt-office");

// บัญชีจำลองใน evt-office: รหัสผ่าน "pw-<username>" · menus = เมนูย่อย EVT Ad Content ที่มีสิทธิ์ดู · totp = ต้องส่ง OTP 123456
const ACCOUNTS: Record<string, { displayName: string; role: string; menus: string[]; totp?: boolean }> = {
  boss: { displayName: "Boss Admin", role: "admin", menus: [] },
  somchai: { displayName: "สมชาย ใจดี", role: "user", menus: ["adContentProjectAdmin"] },
  noaccess: { displayName: "No Access", role: "user", menus: ["adContent"] },
  stranger: { displayName: "Stranger", role: "user", menus: ["adContentSales"] },
  secure: { displayName: "Secure User", role: "user", menus: ["adContentSales"], totp: true },
};
let down = false;
const live = new Set<string>();
const loggedOut: string[] = [];
evtOffice.login = async (username, password, otp) => {
  if (down) return { ok: false, status: 502, message: "ระบบ EVT Staff Portal ไม่ตอบ กรุณาลองใหม่", otpRequired: false };
  const a = ACCOUNTS[username];
  if (!a || password !== `pw-${username}`) return { ok: false, status: 401, message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง", otpRequired: false };
  if (a.totp && otp !== "123456") return { ok: false, status: 401, message: "กรุณากรอกรหัสยืนยัน 2 ขั้น", otpRequired: true };
  const token = `tok-${username}-${live.size}`;
  live.add(token);
  return { ok: true, token };
};
evtOffice.me = async (token) => {
  const username = token.split("-")[1];
  const a = ACCOUNTS[username];
  const features = Object.fromEntries(a.menus.map((m) => [m, { view: true }]));
  return { username: username.toUpperCase(), displayName: a.displayName, role: roleFromEvtOffice(a.role, features) };
};
evtOffice.logout = async (token) => {
  live.delete(token);
  loggedOut.push(token);
};

await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const login = async (body: object) => {
  const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
};
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test("โหมด evt-office: /api/auth/mode บอกหน้า login", async () => {
  assert.deepEqual(await (await app.request("/api/auth/mode")).json(), { mode: "evt-office" });
});

test("มีแค่เมนูเปิดระบบ ไม่มีเมนูบทบาท → 403 no_access · token ของ evt-office ถูกคืนทันที", async () => {
  const r = await login({ username: "noaccess", password: "pw-noaccess" });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, "no_access");
  assert.equal(live.size, 0);
});

test("ผู้ดูแลระบบ evt-office → super_admin อัตโนมัติ · username เก็บเป็นตัวพิมพ์เล็ก", async () => {
  const r = await login({ username: "Boss", password: "pw-boss" });
  assert.equal(r.status, 200);
  const me = await api("/api/auth/me", "GET", r.cookie);
  assert.equal(me.body.role, "super_admin");
  const [u] = await db.select().from(s.users).where(eq(s.users.evtUsername, "boss"));
  assert.deepEqual([u.displayName, u.passwordHash, u.email], ["Boss Admin", null, null]);
  assert.equal(live.size, 0, "ไม่เก็บ token ของ evt-office");
});

test("บทบาทมาจากเมนูย่อยใน evt-office · ไม่ต้องลงทะเบียนก่อน · โครงการมาจากหน้าโครงการ", async () => {
  const boss = (await login({ username: "boss", password: "pw-boss" })).cookie;
  await api("/api/admin/projects/CU/admins", "POST", boss, { username: "SomChai" });
  const r = await login({ username: "somchai", password: "pw-somchai" });
  assert.equal(r.status, 200);
  const me = (await api("/api/auth/me", "GET", r.cookie)).body;
  assert.deepEqual([me.role, me.projectCodes, me.mustChangePassword], ["project_admin", ["CU"], false]);
  const [u] = await db.select().from(s.users).where(eq(s.users.evtUsername, "somchai"));
  assert.equal(u.displayName, "สมชาย ใจดี", "ชื่อที่แสดงตาม evt-office");
});

test("บทบาทเปลี่ยนใน evt-office → login ครั้งถัดไปได้บทบาทใหม่ + audit", async () => {
  ACCOUNTS.somchai.menus = ["adContentSales", "adContentApprover"];
  const me = (await api("/api/auth/me", "GET", (await login({ username: "somchai", password: "pw-somchai" })).cookie)).body;
  assert.equal(me.role, "ad_approver", "หลายบทบาท = เลือกสูงสุด");
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "user"));
  assert.ok(logs.some((l: any) => /project_admin → ad_approver/.test(l.detail ?? "")));
});

test("roleFromEvtOffice: ลำดับบทบาท", () => {
  const v = { view: true };
  assert.equal(roleFromEvtOffice("admin", {}), "super_admin");
  assert.equal(roleFromEvtOffice("user", { adContentAdmin: v, adContentSales: v }), "super_admin");
  assert.equal(roleFromEvtOffice("user", { adContentApprover: v, adContentProjectAdmin: v }), "ad_approver");
  assert.equal(roleFromEvtOffice("user", { adContentProjectAdmin: v, adContentSales: v }), "project_admin");
  assert.equal(roleFromEvtOffice("user", { adContentSales: v }), "sales");
  assert.equal(roleFromEvtOffice("user", { adContent: v }), null);
});

test("2FA: ไม่ส่ง OTP → 401 otpRequired (ไม่นับเป็นรหัสผิด) · ส่ง OTP ถูก → เข้าได้", async () => {
  for (let i = 0; i < 6; i++) {
    const r = await login({ username: "secure", password: "pw-secure" });
    assert.equal(r.status, 401);
    assert.equal(r.body.otpRequired, true);
  }
  assert.equal((await login({ username: "secure", password: "pw-secure", otp: "123456" })).status, 200);
});

test("รหัสผิด 5 ครั้ง → 429 · evt-office ล่ม → 502 (ไม่นับ)", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login({ username: "stranger", password: "wrong" })).status, 401);
  assert.equal((await login({ username: "stranger", password: "pw-stranger" })).status, 429);
  down = true;
  const r = await login({ username: "boss", password: "pw-boss" });
  assert.equal(r.status, 502);
  assert.match(r.body.message, /ไม่ตอบ/);
  down = false;
});

test("ปิดบัญชีในระบบนี้ → 403 แม้ evt-office ยังให้สิทธิ์", async () => {
  await db.update(s.users).set({ active: false }).where(eq(s.users.evtUsername, "somchai"));
  assert.equal((await login({ username: "somchai", password: "pw-somchai" })).body.error, "account_disabled");
});

test("รหัสผ่านจัดการที่ evt-office: เปลี่ยนรหัสในระบบนี้ไม่ได้ · ไม่มี API จัดการผู้ใช้", async () => {
  const boss = (await login({ username: "boss", password: "pw-boss" })).cookie;
  assert.equal((await api("/api/auth/password", "POST", boss, { current: "a", next: "b" })).body.error, "managed_by_evt_office");
  assert.equal((await app.request("/api/admin/users", { headers: { cookie: boss } })).status, 404, "ไม่มี API จัดการผู้ใช้แล้ว");
});

test("audit ไม่เก็บ username ที่พิมพ์ (เก็บ sha256) และไม่เก็บรหัสผ่าน", async () => {
  const logs = JSON.stringify(await db.select().from(s.auditLogs));
  assert.ok(!logs.includes("stranger") && !logs.includes("pw-"));
});
