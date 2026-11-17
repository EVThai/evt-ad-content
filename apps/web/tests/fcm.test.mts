// FCM HTTP v1 (AD-207) — JWT ลงลายเซ็นถูก, แลก token, ส่ง data message, แยก token เสีย · ใช้ key ทิ้งและ fetch ปลอม (ไม่ต่อ Google)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createVerify, generateKeyPairSync } from "crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const calls: { url: string; init: RequestInit }[] = [];
globalThis.fetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  if (url === "https://oauth2.googleapis.com/token") return new Response(JSON.stringify({ access_token: "at-123", expires_in: 3600 }));
  const token = JSON.parse(String(init.body)).message.token;
  return new Response("{}", { status: token === "dead" ? 404 : token === "flaky" ? 503 : 200 });
}) as typeof fetch;

const { push } = await import("../src/server/fcm");

test("ไม่ตั้ง FCM_SERVICE_ACCOUNT_JSON → ไม่ส่ง (configured: false)", async () => {
  delete process.env.FCM_SERVICE_ACCOUNT_JSON;
  assert.deepEqual(await push.sendSync(["a"], { type: "sync" }), { configured: false, sent: 0, failed: 0, invalidTokens: [] });
  assert.equal(calls.length, 0);
});

test("ส่งได้: JWT RS256 ตรวจลายเซ็นผ่าน · ส่งทีละ token แบบ HIGH · แยก token เสีย", async () => {
  process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({
    project_id: "evt-test",
    client_email: "fcm@evt-test.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"),
  });
  const r = await push.sendSync(["ok", "dead", "flaky"], { type: "sync", reason: "emergency", id: "x" });
  assert.deepEqual(r, { configured: true, sent: 1, failed: 2, invalidTokens: ["dead"] });

  const tokenCall = calls.find((c) => c.url === "https://oauth2.googleapis.com/token")!;
  const jwt = new URLSearchParams(String(tokenCall.init.body)).get("assertion")!;
  const [h, p, sig] = jwt.split(".");
  assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, "base64url")));
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  assert.equal(claims.scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.equal(claims.iss, "fcm@evt-test.iam.gserviceaccount.com");

  const sends = calls.filter((c) => c.url.includes("fcm.googleapis.com"));
  assert.equal(sends.length, 3);
  assert.equal(sends[0].url, "https://fcm.googleapis.com/v1/projects/evt-test/messages:send");
  assert.equal((sends[0].init.headers as Record<string, string>).authorization, "Bearer at-123");
  assert.deepEqual(JSON.parse(String(sends[0].init.body)), {
    message: { token: "ok", data: { type: "sync", reason: "emergency", id: "x" }, android: { priority: "HIGH" } },
  });
});

test("access token ถูก cache ระหว่างเรียก", async () => {
  const before = calls.filter((c) => c.url.includes("oauth2")).length;
  await push.sendSync(["ok"], { type: "sync" });
  assert.equal(calls.filter((c) => c.url.includes("oauth2")).length, before);
});
