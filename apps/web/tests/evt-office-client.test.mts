// ตัวเรียก evt-office (evt-office.ts) ระดับ HTTP — แทน fetch ด้วยตัวปลอม ไม่ต่อ portal จริง
// (evt-login.test.mts ทดสอบ flow login ของระบบนี้โดยแทนที่ evtOffice ทั้งก้อน)
import assert from "node:assert/strict";
import { describe, test } from "node:test";

process.env.EVT_OFFICE_API_URL = "https://portal.test/";
const { evtOffice, evtOfficeEnabled, roleFromEvtOffice } = await import("../src/server/evt-office");

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
function mockFetch(respond: (url: string) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return respond(String(url));
  }) as typeof fetch;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("เปิดใช้เมื่อตั้ง EVT_OFFICE_API_URL", () => {
  assert.equal(evtOfficeEnabled(), true);
});

describe("login", () => {
  test("สำเร็จ → token · ส่ง client=ad-content · ตัด / ท้าย URL", async () => {
    mockFetch(() => json(200, { ok: true, token: "tok-1" }));
    assert.deepEqual(await evtOffice.login("somchai", "pw", "123456"), { ok: true, token: "tok-1" });
    assert.equal(calls[0].url, "https://portal.test/api/mobile/auth/login");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { username: "somchai", password: "pw", otp: "123456", client: "ad-content" });
  });

  test("OTP ว่าง → ไม่ส่งช่อง otp", async () => {
    mockFetch(() => json(200, { ok: true, token: "t" }));
    await evtOffice.login("a", "b", "");
    assert.equal("otp" in JSON.parse(String(calls[0].init.body)), false);
  });

  test("รหัสผิด → 401 + ข้อความจาก portal · ต้องใช้ OTP → otpRequired", async () => {
    mockFetch(() => json(401, { error: "รหัสไม่ถูก" }));
    assert.deepEqual(await evtOffice.login("a", "b"), { ok: false, status: 401, message: "รหัสไม่ถูก", otpRequired: false });
    mockFetch(() => json(401, { otpRequired: true }));
    const r = await evtOffice.login("a", "b");
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.otpRequired, true);
    assert.equal(!r.ok && r.message, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  });

  test("portal ล่ม (5xx / ตอบไม่ใช่ JSON) → 502 · ถูกจำกัด → 429 · 200 แต่ไม่มี token → ไม่ผ่าน", async () => {
    mockFetch(() => new Response("<html>bad gateway</html>", { status: 503 }));
    const down = await evtOffice.login("a", "b");
    assert.equal(!down.ok && down.status, 502);
    assert.match(!down.ok ? down.message : "", /ไม่ตอบ/);
    mockFetch(() => json(429, { error: "ช้าลงหน่อย" }));
    const limited = await evtOffice.login("a", "b");
    assert.equal(!limited.ok && limited.status, 429);
    mockFetch(() => json(200, { ok: true }));
    assert.equal((await evtOffice.login("a", "b")).ok, false);
  });
});

describe("me / logout", () => {
  test("me → username/ชื่อ/บทบาทจากเมนูย่อย · ส่ง Bearer token", async () => {
    mockFetch(() => json(200, { user: { username: "somchai", displayName: "สมชาย", role: "staff" }, features: { adContentSales: { view: true } } }));
    assert.deepEqual(await evtOffice.me("tok"), { username: "somchai", displayName: "สมชาย", role: "sales" });
    assert.equal(new Headers(calls[0].init.headers).get("authorization"), "Bearer tok");
  });

  test("me ไม่มี features → ไม่มีบทบาท · HTTP ไม่ ok → throw", async () => {
    mockFetch(() => json(200, { user: { username: "x", displayName: "X", role: "staff" } }));
    assert.equal((await evtOffice.me("t")).role, null);
    mockFetch(() => json(401, {}));
    await assert.rejects(evtOffice.me("t"), /HTTP 401/);
  });

  test("logout เรียก portal · เครือข่ายล่มก็ไม่ throw", async () => {
    mockFetch(() => json(200, {}));
    await evtOffice.logout("tok");
    assert.equal(calls[0].url, "https://portal.test/api/mobile/auth/logout");
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    await evtOffice.logout("tok");
  });
});

test("บทบาท: admin ของ portal = super_admin · หลายเมนูเลือกสูงสุด · ไม่มีสิทธิ์ = null", () => {
  assert.equal(roleFromEvtOffice("admin", {}), "super_admin");
  assert.equal(roleFromEvtOffice("staff", { adContentAdmin: { view: true } }), "super_admin");
  assert.equal(roleFromEvtOffice("staff", { adContentSales: { view: true }, adContentApprover: { view: true } }), "ad_approver");
  assert.equal(roleFromEvtOffice("staff", { adContentSales: { view: true }, adContentProjectAdmin: { view: true } }), "project_admin");
  assert.equal(roleFromEvtOffice("staff", { adContentSales: { view: false } }), null);
  assert.equal(roleFromEvtOffice("staff", {}), null);
});
