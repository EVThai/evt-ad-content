// presigned URL ของ R2 (r2.ts) — เซ็นในเครื่อง ไม่ต่อ R2 จริง · ตรวจปลายทาง (bucket ในชื่อโฮสต์), อายุ URL และ header ที่เซ็น
import assert from "node:assert/strict";
import { test } from "node:test";

Object.assign(process.env, { R2_ACCOUNT_ID: "acc123", R2_ACCESS_KEY_ID: "AKIATEST", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "evt-ad-media" });
const { storage } = await import("../src/server/r2");
const { env } = await import("../src/server/env");
const KEY = "media/2026/12/0b6f6c1e-2c56-4f0e-9a2b-1d3c4e5f6a7b.mp4";

test("อัปโหลด: PUT ไป bucket ของบัญชี R2 · อายุตาม MEDIA_UPLOAD_URL_TTL", async () => {
  const u = new URL(await storage.presignUpload(KEY, "video/mp4"));
  // SDK ใช้แบบ virtual-hosted (bucket อยู่ในชื่อโฮสต์) — R2 รองรับ
  assert.equal(u.host, "evt-ad-media.acc123.r2.cloudflarestorage.com");
  assert.equal(u.pathname, `/${KEY}`);
  assert.equal(u.searchParams.get("X-Amz-Expires"), String(env.uploadTtl()));
  // เซ็นแค่ host — Content-Type ไม่ถูกบังคับใน URL (ขนาดไฟล์จริงตรวจด้วย HeadObject ตอน complete)
  assert.equal(u.searchParams.get("X-Amz-SignedHeaders"), "host");
  assert.match(u.searchParams.get("X-Amz-Credential") ?? "", /^AKIATEST\//);
  assert.ok(u.searchParams.get("X-Amz-Signature"));
});

test("ดาวน์โหลด: GET อายุตาม MEDIA_DOWNLOAD_URL_TTL · ไม่ใช่ r2.dev", async () => {
  const u = new URL(await storage.presignDownload(KEY));
  assert.equal(u.searchParams.get("X-Amz-Expires"), String(env.downloadTtl()));
  assert.ok(!u.host.endsWith("r2.dev"));
  assert.equal(u.host, "evt-ad-media.acc123.r2.cloudflarestorage.com");
  assert.equal(u.pathname, `/${KEY}`);
});
