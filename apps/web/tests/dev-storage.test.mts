// ที่เก็บไฟล์แทน R2 ตอนรัน local (dev-storage.ts) — ลายเซ็น, กัน path ออกนอกโฟลเดอร์, ปิดใน production / เมื่อมี R2
// ทำงานใน temp directory (process.chdir) ไม่แตะ apps/web/.dev-storage จริง
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { createTestDb } from "./helpers/db.mts";

await createTestDb();
// helpers/db ตั้ง R2_* ปลอมไว้ — ชุดนี้ต้องการโหมด dev-storage
delete process.env.R2_ACCOUNT_ID;
const { app } = await import("../src/server/app");
const { devStorageEnabled, devUrl, devHead, devDelete } = await import("../src/server/dev-storage");
const { storage } = await import("../src/server/r2");

const dir = mkdtempSync(path.join(tmpdir(), "evt-dev-storage-"));
const cwd = process.cwd();
process.chdir(dir);
process.on("exit", () => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
});

const KEY = "media/2026/12/0b6f6c1e-2c56-4f0e-9a2b-1d3c4e5f6a7b.png";
const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

test("เปิดเมื่อไม่ใช่ production และไม่ได้ตั้ง R2", () => {
  assert.equal(devStorageEnabled(), true);
  process.env.R2_ACCOUNT_ID = "x";
  assert.equal(devStorageEnabled(), false);
  delete process.env.R2_ACCOUNT_ID;
});

test("PUT แล้ว GET ไฟล์เดิมกลับมา + Content-Type ตามนามสกุล · storage ใช้ URL นี้", async () => {
  const url = devUrl(KEY);
  assert.equal(await storage.presignUpload(KEY, "image/png"), url);
  assert.equal(await storage.presignDownload(KEY), url);
  assert.equal((await app.request(url, { method: "PUT", body: bytes })).status, 200);
  const res = await app.request(url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
  assert.deepEqual(await devHead(KEY), { bytes: bytes.length, contentType: null });
  assert.deepEqual(await storage.headObject(KEY), { bytes: bytes.length, contentType: null });
});

test("ลายเซ็นผิด/ไม่มี → 404", async () => {
  assert.equal((await app.request(`/api/dev-storage/${KEY}`)).status, 404);
  assert.equal((await app.request(`/api/dev-storage/${KEY}?sig=${"0".repeat(32)}`)).status, 404);
  const other = "media/2026/12/11111111-2222-4333-8444-555555555555.png";
  assert.equal((await app.request(`/api/dev-storage/${other}?sig=${devUrl(KEY).split("sig=")[1]}`)).status, 404, "ลายเซ็นของไฟล์อื่น");
});

test("key นอกรูปแบบ (../, absolute, ไม่ใช่ media/) → 404 และไม่เขียนไฟล์", async () => {
  for (const key of ["../package.json", "media/2026/12/../../x.png", "other/2026/12/0b6f6c1e-2c56-4f0e-9a2b-1d3c4e5f6a7b.png", "media/2026/12/not-a-uuid.png"]) {
    const url = devUrl(key);
    assert.equal((await app.request(url, { method: "PUT", body: bytes })).status, 404, key);
    assert.equal(await devHead(key), null, key);
  }
});

test("ไฟล์ที่ไม่มี → GET 404 / head null · ลบแล้วหาย (ลบซ้ำไม่ error)", async () => {
  const missing = "media/2026/12/99999999-2222-4333-8444-555555555555.mp4";
  assert.equal((await app.request(devUrl(missing))).status, 404);
  assert.equal(await devHead(missing), null);
  await devDelete(KEY);
  await storage.deleteObject(KEY);
  assert.equal(await devHead(KEY), null);
});

test("production → route ปิด (404) แม้ลายเซ็นถูก", async () => {
  const env = process.env as Record<string, string | undefined>;
  const prev = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    assert.equal((await app.request(devUrl(KEY), { method: "PUT", body: bytes })).status, 404);
  } finally {
    env.NODE_ENV = prev;
  }
});
