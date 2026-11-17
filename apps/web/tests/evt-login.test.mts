// login ด้วยบัญชี evt-office (AD-117) — stub evtOffice (ไม่ต่อ portal จริง)
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
process.env.EVT_OFFICE_API_URL = "https://api.evt.test";
const { app } = await import("../src/server/app");
const { evtOffice } = await import("../src/server/evt-office");

// บัญชีจำลองใน evt-office: รหัสผ่าน "pw-<username>" · totp = ต้องส่ง OTP 123456
const ACCOUNTS: Record<string, { displayName: string; role: string; adContent: boolean; totp?: boolean }> = {
  boss: { displayName: "Boss Admin", role: "admin", adContent: true },
  somchai: { displayName: "สมชาย ใจดี", role: "user", adContent: true },
  noaccess: { displayName: "No Access", role: "user", adContent: false },
  stranger: { displayName: "Stranger", role: "user", adContent: true },
  secure: { displayName: "Secure User", role: "user", adContent: true, totp: true },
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
  return { username: username.toUpperCase(), displayName: a.displayName, role: a.role, canUseAdContent: a.adContent };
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

test("ไม่มีสิทธิ์เมนู EVT Ad Content → 403 no_access · token ของ evt-office ถูกคืนทันที", async () => {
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

test("มีสิทธิ์แต่ยังไม่ได้กำหนดบทบาท → 403 not_registered · super_admin เพิ่มด้วย username แล้วเข้าได้ตาม role", async () => {
  assert.equal((await login({ username: "somchai", password: "pw-somchai" })).body.error, "not_registered");
  const boss = (await login({ username: "boss", password: "pw-boss" })).cookie;
  const created = await api("/api/admin/users", "POST", boss, { evtUsername: "SomChai", displayName: "x", role: "project_admin", projectCodes: ["CU"] });
  assert.equal(created.status, 201);
  assert.equal(created.body.temporaryPassword, undefined, "ไม่มีรหัสชั่วคราว");
  const r = await login({ username: "somchai", password: "pw-somchai" });
  assert.equal(r.status, 200);
  const me = (await api("/api/auth/me", "GET", r.cookie)).body;
  assert.deepEqual([me.role, me.projectCodes, me.mustChangePassword], ["project_admin", ["CU"], false]);
  const [u] = await db.select().from(s.users).where(eq(s.users.evtUsername, "somchai"));
  assert.equal(u.displayName, "สมชาย ใจดี", "ชื่อที่แสดงตาม evt-office");
});

test("2FA: ไม่ส่ง OTP → 401 otpRequired (ไม่นับเป็นรหัสผิด) · ส่ง OTP ถูก → เข้าได้", async () => {
  const boss = (await login({ username: "boss", password: "pw-boss" })).cookie;
  await api("/api/admin/users", "POST", boss, { evtUsername: "secure", displayName: "s", role: "sales" });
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

test("รหัสผ่านจัดการที่ evt-office: เปลี่ยน/รีเซ็ตรหัสในระบบนี้ไม่ได้", async () => {
  const boss = (await login({ username: "boss", password: "pw-boss" })).cookie;
  assert.equal((await api("/api/auth/password", "POST", boss, { current: "a", next: "b" })).body.error, "managed_by_evt_office");
  const [u] = await db.select().from(s.users).where(eq(s.users.evtUsername, "secure"));
  assert.equal((await api(`/api/admin/users/${u.id}/reset-password`, "POST", boss)).body.error, "managed_by_evt_office");
});

test("audit ไม่เก็บ username ที่พิมพ์ (เก็บ sha256) และไม่เก็บรหัสผ่าน", async () => {
  const logs = JSON.stringify(await db.select().from(s.auditLogs));
  assert.ok(!logs.includes("stranger") && !logs.includes("pw-"));
});
