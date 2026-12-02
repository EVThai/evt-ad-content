// เตรียมข้อมูลผ่าน API จริง (ใช้ cookie ของ page/context) — ให้ test แต่ละไฟล์สร้างข้อมูลของตัวเอง ไม่พึ่งลำดับไฟล์อื่น
import { createHash } from "crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";
import { e2eDatabaseUrl } from "./env";
import { solidPng } from "./helpers";

const todayBkk = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["get"]>>, what: string): Promise<T> {
  expect(res.ok(), `${what}: HTTP ${res.status()} ${await res.text().catch(() => "")}`).toBe(true);
  return (await res.json().catch(() => ({}))) as T;
}

export async function advertiserId(request: APIRequestContext, name: string) {
  const { advertisers } = await ok<{ advertisers: { id: string; name: string }[] }>(await request.get("/api/admin/advertisers"), "รายชื่อผู้ลงโฆษณา");
  const a = advertisers.find((x) => x.name === name);
  expect(a, `ไม่พบผู้ลงโฆษณา ${name}`).toBeTruthy();
  return a!.id;
}

/** อัปโหลดภาพเข้าคลังสื่อผ่าน API (ขอ URL → PUT ไฟล์ → complete) — แบบเดียวกับที่หน้าเว็บทำ */
export async function uploadImage(request: APIRequestContext, advertiser: string, name = `e2e-${Date.now().toString(36)}.png`) {
  const png = solidPng();
  const up = await ok<{ mediaId: string; uploadUrl: string }>(
    await request.post("/api/admin/media/upload-url", {
      data: { advertiserId: advertiser, kind: "image", mime: "image/png", bytes: png.length, originalName: name, width: 1280, height: 720, durationMs: 10000 },
    }),
    "ขอ URL อัปโหลด",
  );
  await ok(await request.put(up.uploadUrl, { data: png, headers: { "content-type": "image/png" } }), "PUT ไฟล์");
  await ok(await request.post(`/api/admin/media/${up.mediaId}/complete`, { data: { sha256: createHash("sha256").update(png).digest("hex") } }), "complete");
  return { id: up.mediaId, name };
}

type CampaignOpts = {
  name: string;
  kind?: "network_ad" | "project_pr" | "system";
  ownerProjectCode?: string;
  advertiserId?: string;
  categoryCode?: string;
  /** โครงการที่ลงทั้งโครงการ */
  targets?: string[];
  creatives?: { mediaId?: string; text?: string }[];
  /** submit = ส่งขออนุมัติ · approve = ส่งแล้วอนุมัติ */
  until?: "draft" | "submit" | "approve";
};

/** สร้างแคมเปญ + พื้นที่ + สื่อ แล้วเดิน workflow ถึงขั้นที่ต้องการ (cookie ต้องเป็นผู้อนุมัติได้ถ้า until=approve) */
export async function createCampaign(request: APIRequestContext, o: CampaignOpts) {
  const { id } = await ok<{ id: string }>(
    await request.post("/api/admin/campaigns", {
      data: { name: o.name, kind: o.kind ?? "system", ownerProjectCode: o.ownerProjectCode ?? null, advertiserId: o.advertiserId ?? null, categoryCode: o.categoryCode ?? null, startDate: todayBkk() },
    }),
    "สร้างแคมเปญ",
  );
  for (const p of o.targets ?? [])
    await ok(await request.post(`/api/admin/campaigns/${id}/targets`, { data: { projectCode: p, routeId: null, stopId: null, deviceId: null } }), "เพิ่มพื้นที่");
  for (const c of o.creatives ?? [])
    await ok(
      await request.post(`/api/admin/campaigns/${id}/creatives`, { data: { channel: "announcer_screen", mediaId: c.mediaId ?? null, text: c.text ?? null, lang: c.text ? "th" : null } }),
      "เพิ่มสื่อ",
    );
  if (o.until === "submit" || o.until === "approve") await ok(await request.post(`/api/admin/campaigns/${id}/transition`, { data: { action: "submit" } }), "ส่งขออนุมัติ");
  if (o.until === "approve") await ok(await request.post(`/api/admin/campaigns/${id}/transition`, { data: { action: "approve" } }), "อนุมัติ");
  return id;
}

/** SQL ตรงกับฐานข้อมูล E2E — เฉพาะข้อมูลที่หน้าเว็บสร้างไม่ได้ (เช่น ยอดเล่นที่ปกติมาจากอุปกรณ์) */
export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  const db = new Client({ connectionString: e2eDatabaseUrl() });
  await db.connect();
  try {
    return (await db.query(text, params)).rows as T[];
  } finally {
    await db.end();
  }
}

export { todayBkk };
