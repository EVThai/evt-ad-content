// อุปกรณ์ส่ง header x-device-key · DB เก็บ sha256(key) — key แสดงครั้งเดียวตอนลงทะเบียนอุปกรณ์
import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { getDb, schema } from "@evt/ad-db";
import { sha256Hex } from "./crypto";

export type DeviceRow = typeof schema.devices.$inferSelect;
export type DeviceEnv = { Variables: { device: DeviceRow } };

export const requireDevice = createMiddleware<DeviceEnv>(async (c, next) => {
  const key = c.req.header("x-device-key");
  if (!key || key.length < 20) return c.json({ error: "unauthorized" }, 401);
  const db = getDb();
  const [device] = await db
    .select()
    .from(schema.devices)
    .where(and(eq(schema.devices.keyHash, sha256Hex(key)), eq(schema.devices.active, true)))
    .limit(1);
  if (!device) return c.json({ error: "unauthorized" }, 401);
  c.set("device", device);
  await next();
});
