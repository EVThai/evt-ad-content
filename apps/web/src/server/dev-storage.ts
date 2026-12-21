// ที่เก็บไฟล์แทน R2 ตอนรัน local (dev) — ใช้เมื่อไม่ได้ตั้ง R2_ACCOUNT_ID และไม่ใช่ production
// ไฟล์อยู่ที่ apps/web/.dev-storage/ (gitignore) · URL อัปโหลด/ดาวน์โหลดเป็น /api/dev-storage/<key>?sig=… ของเซิร์ฟเวอร์นี้เอง
// sig กันแค่การเดา path ระหว่าง dev — ไม่ใช่ระบบความปลอดภัยของ production (production ใช้ R2 presigned URL เสมอ)
import { createHmac } from "crypto";
import { mkdir, readFile, rm, stat, writeFile } from "fs/promises";
import { Hono } from "hono";
import path from "path";
import { safeEqual } from "./crypto";

export const devStorageEnabled = () => process.env.NODE_ENV !== "production" && !process.env.R2_ACCOUNT_ID?.trim();

const sign = (key: string) => createHmac("sha256", "evt-ad-dev-storage").update(key).digest("hex").slice(0, 32);

/**
 * key ของสื่อ (media/YYYY/MM/<uuid>.<ext>) → path ในโฟลเดอร์ — กัน ../ ออกนอกโฟลเดอร์
 * เขียน path.join(process.cwd(), ".dev-storage", …) ตรงๆ ให้ bundler รู้ขอบเขต (ไม่งั้น trace ทั้งโปรเจกต์ตอน build)
 */
function fileOf(key: string) {
  const m = /^media\/(\d{4})\/(\d{2})\/([0-9a-f-]{36}\.[a-z0-9]{2,5})$/.exec(key);
  if (!m) return null;
  return path.join(process.cwd(), ".dev-storage", "media", m[1], m[2], m[3]);
}

export const devUrl = (key: string) => `/api/dev-storage/${key}?sig=${sign(key)}`;

export async function devHead(key: string) {
  const f = fileOf(key);
  if (!f) return null;
  const s = await stat(f).catch(() => null);
  return s ? { bytes: s.size, contentType: null } : null;
}

export async function devDelete(key: string) {
  const f = fileOf(key);
  if (f) await rm(f, { force: true });
}

const MIME: Record<string, string> = {
  mp4: "video/mp4",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  apk: "application/vnd.android.package-archive",
  // เพลงพื้นหลัง (AD-177)
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

/** PUT = browser อัปโหลด · GET = ดูตัวอย่าง/อุปกรณ์ดาวน์โหลด */
export const devStorageRoutes = new Hono()
  .use(async (c, next) => {
    if (!devStorageEnabled()) return c.json({ error: "not_found" }, 404);
    await next();
  })
  .on(["PUT", "GET"], "/*", async (c) => {
    const key = c.req.path.replace(/^.*\/dev-storage\//, "");
    const f = fileOf(key);
    if (!f || !safeEqual(c.req.query("sig") ?? "", sign(key))) return c.json({ error: "not_found" }, 404);
    if (c.req.method === "PUT") {
      await mkdir(path.dirname(f), { recursive: true });
      await writeFile(f, Buffer.from(await c.req.arrayBuffer()));
      return c.body(null, 200);
    }
    const data = await readFile(f).catch(() => null);
    if (!data) return c.json({ error: "not_found" }, 404);
    return c.body(data, 200, { "Content-Type": MIME[key.split(".").pop() ?? ""] ?? "application/octet-stream" });
  });
