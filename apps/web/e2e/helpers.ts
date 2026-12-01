// ตัวช่วยของ E2E
import { deflateSync } from "zlib";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { E2E_PASSWORD, authFile, type E2eRole } from "./env";

export async function login(page: Page, username: string, password = E2E_PASSWORD, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("ชื่อผู้ใช้หรืออีเมล").fill(username);
  await page.getByLabel("รหัสผ่าน").fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
}

/** หน้าใหม่ที่ login เป็นบทบาทอื่น (ใช้ cookie จาก auth.setup.ts) */
export async function pageAs(browser: Browser, role: E2eRole) {
  const context = await browser.newContext({ storageState: authFile(role) });
  return context.newPage();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** combobox ของ SearchSelect — ชื่อที่ได้ยิน = ข้อความใน <label> + ค่าที่เลือกอยู่ จึงจับเฉพาะคำนำหน้า */
export const combobox = (scope: Page | Locator, label: string) => scope.getByRole("combobox", { name: new RegExp(`^${escapeRe(label)}(\\s|$)`) });

/** ข้อความแจ้งเตือนของฟอร์ม — ข้าม route announcer ของ Next (role="alert" ที่ใส่ชื่อหน้าหลังเปลี่ยนหน้าแบบ client) */
export const formAlert = (scope: Page | Locator) => scope.locator('[role="alert"]:not(#__next-route-announcer__)').filter({ hasText: /\S/ });

/** เลือกค่าใน SearchSelect (combobox พิมพ์ค้นหาได้) — label = ข้อความใน <label> ที่ครอบอยู่ */
export async function pick(scope: Page | Locator, label: string, option: string | RegExp) {
  const box = combobox(scope, label);
  await box.click();
  if (typeof option === "string") await box.fill(option);
  await scope.getByRole("option", { name: option }).first().click();
  await expect(box).not.toHaveAttribute("aria-expanded", "true");
}

/** section ของหน้า (การ์ด) ที่มีหัวข้อนี้ */
export const section = (page: Page, heading: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** PNG สีพื้นขนาดที่กำหนด (ค่าเริ่มต้น 1280×720 = ผ่านสเปก D-5) — สีต่างกันทุกครั้ง sha256 จึงไม่ซ้ำ */
export function solidPng(width = 1280, height = 720, rgb: [number, number, number] = [Math.random() * 255, Math.random() * 255, Math.random() * 255].map(Math.floor) as [number, number, number]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** ชื่อไม่ซ้ำต่อรอบ (ฐานข้อมูล reset ทุกครั้งอยู่แล้ว แต่กันชนกันเมื่อ reuse เซิร์ฟเวอร์และรันซ้ำบางไฟล์) */
export const uniq = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;
