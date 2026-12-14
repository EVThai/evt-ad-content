// หน้าอุปกรณ์ (เครื่องในรถเป็นตาราง หนึ่งเครื่องต่อแถว): key แอป (ออก/ยกเลิก) · เครื่องที่ลงทะเบียนเองผ่าน API (ตั้งชื่อ/โครงการ/เส้นทาง/สั่งอัพเดต/ปิด-เปิด/ลบ)
// · อัปโหลดเวอร์ชันแอป (APK) / versionCode ต่ำ / ยกเลิก · สิทธิ์ของผู้ดูแลโครงการ
import { randomUUID } from "crypto";
import { expect, test, type Page } from "@playwright/test";
import { createCampaign, sql, todayBkk } from "./api";
import { authFile } from "./env";
import { combobox, pick, uniq } from "./helpers";

const CRON_SECRET = "e2e-cron-secret-0123456789";

test.describe.configure({ mode: "serial" });

let appKey = "";
let deviceKey = "";
const model = uniq("Galaxy E2E");
const installs = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "เครื่องที่ติดตั้งแอป StationAnnouncer" }) });
const keys = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: /^Key แอป StationAnnouncer/ }) });
const releases = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "อัปเดตแอป StationAnnouncer" }) });

test("ออก key แอป → แสดงครั้งเดียว", async ({ page }) => {
  await page.goto("/devices");
  const k = keys(page);
  await k.getByLabel("ชื่อ key").fill("E2E key");
  await k.getByRole("button", { name: "ออก key ใหม่" }).click();
  const box = k.getByRole("status");
  await expect(box).toContainText('Key "E2E key" (แสดงครั้งเดียว)');
  appKey = (await box.locator("p.font-mono").textContent())!.trim();
  expect(appKey.length).toBeGreaterThan(20);
  await box.getByRole("button", { name: "ปิด" }).click();
  await expect(k.getByRole("status")).toHaveCount(0);
  await page.reload();
  await expect(keys(page)).not.toContainText(appKey);
});

test("เครื่องลงทะเบียนเอง → ตั้งชื่อ · กำหนดโครงการ/เส้นทาง · สั่งอัพเดต · ปิด/เปิดใช้", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const reg = await page.request.post("/api/station/devices/register", { headers: { "x-api-key": appKey }, data: { install_id: randomUUID(), app_version: "1.0.1", model } });
  expect(reg.status()).toBe(201);
  deviceKey = ((await reg.json()) as { device_key: string }).device_key;

  await page.goto("/devices");
  const item = installs(page).getByRole("row").filter({ hasText: model });
  await expect(item).toContainText("แอป 1.0.1");
  await expect(installs(page).getByRole("columnheader")).toHaveText([/^เครื่อง/, /^ข้อมูลรถ/, /^สถานะล่าสุด/, /^กำหนดจากเว็บ/, "จัดการ"]);
  await expect(item.getByText("ใช้งานอยู่", { exact: true })).toBeVisible();
  // รอให้บันทึก (PATCH) เสร็จก่อนโหลดหน้าใหม่ — ไม่งั้น reload ตัดคำขอทิ้ง
  const saved = () => page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/admin/app-installs/"));
  await expect(item.getByTestId("install-name")).toHaveText("ยังไม่ตั้งชื่อ");
  // ตั้งชื่อผ่าน popup (AD-163) · ยกเลิก = ไม่บันทึก
  await item.getByRole("button", { name: /^แก้ไขชื่อเครื่องและข้อมูลรถ/ }).click();
  let dialog = page.getByRole("dialog", { name: "แก้ไขเครื่อง" });
  await dialog.getByLabel("ชื่อเครื่อง").fill("ไม่บันทึก");
  await dialog.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(item.getByTestId("install-name")).toHaveText("ยังไม่ตั้งชื่อ");
  await item.getByRole("button", { name: /^แก้ไขชื่อเครื่องและข้อมูลรถ/ }).click();
  dialog = page.getByRole("dialog", { name: "แก้ไขเครื่อง" });
  await expect(dialog.getByLabel("ชื่อเครื่อง")).toHaveValue("");
  await dialog.getByLabel("ชื่อเครื่อง").fill("รถ E2E 1");
  await Promise.all([saved(), dialog.getByRole("button", { name: "บันทึก" }).click()]);
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const named = installs(page).getByRole("row").filter({ hasText: model });
  await expect(named.getByTestId("install-name")).toHaveText("รถ E2E 1");

  await Promise.all([saved(), pick(named, "โครงการ", "(CU)")]);
  await expect(combobox(named, "เส้นทาง")).toBeEnabled();
  await Promise.all([saved(), pick(named, "เส้นทาง", "สาย 1")]);
  await page.reload();
  const assigned = installs(page).getByRole("row").filter({ hasText: model });
  await expect(combobox(assigned, "โครงการ")).toHaveValue(/\(CU\)/);
  await expect(combobox(assigned, "เส้นทาง")).toHaveValue("สาย 1");

  await assigned.getByRole("button", { name: "สั่งอัพเดตโฆษณา" }).click();
  await expect(assigned.getByText(/สั่งล่าสุด/)).toBeVisible();

  await assigned.getByRole("button", { name: "ปิดใช้" }).click();
  await expect(assigned.getByRole("button", { name: "เปิดใช้" })).toBeVisible();
  await expect(assigned.getByText("ปิดใช้", { exact: true })).toBeVisible(); // ป้ายสถานะ
  await assigned.getByRole("button", { name: "เปิดใช้" }).click();
  await expect(assigned.getByRole("button", { name: "ปิดใช้" })).toBeVisible();
});

test("ข้อมูลรถ (AD-160): เลขทะเบียน + งดให้บริการจากแอป · เลข Chassis กรอกบนเว็บ", async ({ page }) => {
  const app = (path: string, data: unknown) => page.request.post(`/api/station${path}`, { headers: { "x-api-key": appKey, "x-device-key": deviceKey }, data });
  await page.goto("/devices");
  const item = installs(page).getByRole("row").filter({ hasText: model });
  await expect(item.getByTestId("plate")).toHaveText("ยังไม่ได้กรอกในแอป");

  // แอปส่งเลขทะเบียนพร้อมเส้นทาง แล้วคนขับกดงดให้บริการ
  expect((await app("/device/choice", { project_code: "CU", route_id: 101, plate_number: "1กข 1234" })).ok()).toBe(true);
  expect((await app("/device/status", { out_of_service: true })).ok()).toBe(true);
  await page.reload();
  const row = installs(page).getByRole("row").filter({ hasText: model });
  await expect(row.getByTestId("plate")).toHaveText("1กข 1234");
  await expect(row.getByText(/^งดให้บริการ/)).toBeVisible();
  await expect(row.getByText(/^ใช้งานอยู่$/)).toHaveCount(0);

  const saved = () => page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/admin/app-installs/"));
  await row.getByRole("button", { name: /^แก้ไขชื่อเครื่องและข้อมูลรถ/ }).click();
  const dialog = page.getByRole("dialog", { name: "แก้ไขเครื่อง" });
  await expect(dialog.getByTestId("dialog-plate")).toHaveText("1กข 1234"); // แสดงอย่างเดียว
  await expect(dialog.getByLabel("ชื่อเครื่อง")).toHaveValue("รถ E2E 1");
  await dialog.getByLabel("เลข Chassis").fill("mr0fz29g001234567");
  await expect(dialog.getByLabel("เลข Chassis")).toHaveValue("MR0FZ29G001234567");
  await Promise.all([saved(), dialog.getByLabel("เลข Chassis").press("Enter")]);
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(installs(page).getByRole("row").filter({ hasText: model }).getByTestId("chassis")).toHaveText("MR0FZ29G001234567");

  // แบตเตอรี่ (AD-168): ส่งมากับการถามสถานะทุกนาที · ต่ำกว่า 20% และไม่ชาร์จ = แดง + นับในสรุป
  const state = (pct: string, charging: string) =>
    page.request.get("/api/station/device/state", { headers: { "x-api-key": appKey, "x-device-key": deviceKey, "x-battery-pct": pct, "x-battery-charging": charging } });
  expect((await state("15", "false")).ok()).toBe(true);
  await page.reload();
  const battery = installs(page).getByRole("row").filter({ hasText: model }).getByTestId("battery");
  await expect(battery).toHaveAttribute("aria-label", "แบตเตอรี่ 15% (ต่ำ)");
  await expect(battery).toHaveText("15%");
  await expect(installs(page).getByText(/แบตต่ำกว่า 20% และไม่ได้ชาร์จ \d+ เครื่อง/)).toBeVisible();
  expect((await state("15", "true")).ok()).toBe(true);
  await page.reload();
  await expect(installs(page).getByRole("row").filter({ hasText: model }).getByTestId("battery")).toHaveAttribute("aria-label", "แบตเตอรี่ 15% กำลังชาร์จ");
  await expect(installs(page).getByRole("row").filter({ hasText: model }).getByTestId("battery")).toHaveText("15% ⚡");

  // พิกัด (AD-175): แอปส่งเป็นชุด → ตำแหน่งล่าสุด + ลิงก์แผนที่ + CSV
  const at = (minAgo: number) => new Date(Date.now() - minAgo * 60e3).toISOString();
  const located = await page.request.post("/api/station/device/locations", {
    headers: { "x-api-key": appKey, "x-device-key": deviceKey },
    data: { points: [{ at: at(2), lat: 13.7367, lng: 100.5232, accuracy_m: 8 }, { at: at(1), lat: 13.73812, lng: 100.52401, accuracy_m: 6, speed_kmh: 24, route_id: 7 }] },
  });
  expect(await located.json()).toEqual({ accepted: 2, rejected: 0 });
  await page.reload();
  const where = installs(page).getByRole("row").filter({ hasText: model }).getByTestId("location");
  await expect(where).toContainText("ตำแหน่ง 13.73812, 100.52401 ±6 ม.");
  await expect(where.getByRole("link", { name: "แผนที่" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=13.73812,100.52401");
  const [csv] = await Promise.all([page.waitForEvent("download"), where.getByRole("link", { name: "CSV 24 ชม." }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^locations-[0-9a-f]{8}-1d\.csv$/);

  // กลับมาให้บริการ → ป้ายหาย
  expect((await app("/device/status", { out_of_service: false })).ok()).toBe(true);
  await page.reload();
  await expect(installs(page).getByRole("row").filter({ hasText: model }).getByText(/^งดให้บริการ/)).toHaveCount(0);

  // บันทึกการใช้งานเห็นทั้งสามเรื่อง
  await page.goto(`/audit?hideAuth=1&entity=app_install&q=${encodeURIComponent("คนขับกด")}`);
  const rows = page.getByRole("row").filter({ hasText: "รถ E2E 1" });
  await expect(rows.filter({ hasText: "คนขับกดงดให้บริการ" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "คนขับกดกลับมาให้บริการ" })).toHaveCount(1);
  await page.goto(`/audit?hideAuth=1&entity=app_install&q=${encodeURIComponent("1กข 1234")}`);
  await expect(page.getByRole("row").filter({ hasText: "เลขทะเบียน (ไม่มี) → 1กข 1234" })).toHaveCount(1);
  await page.goto("/audit?hideAuth=1&entity=app_install&q=MR0FZ29G001234567");
  await expect(page.getByRole("row").filter({ hasText: "เลข Chassis" })).toHaveCount(1);
});

test("กรองเครื่อง (AD-163): ชื่อ · ข้อมูลรถ · เวอร์ชันแอป · โครงการ · เส้นทาง · ล้างตัวกรอง", async ({ page }) => {
  await page.goto("/devices");
  const box = installs(page);
  const search = box.getByRole("search", { name: "กรองเครื่อง" });
  const mine = box.getByRole("row").filter({ hasText: model });
  const count = search.getByText(/^แสดง \d+ จาก \d+ เครื่อง$/);
  await expect(mine).toHaveCount(1);

  await search.getByLabel("ชื่อเครื่อง").fill("e2e 1"); // ไม่สนตัวพิมพ์
  await expect(mine).toHaveCount(1);
  await search.getByLabel("ชื่อเครื่อง").fill("ไม่มีเครื่องชื่อนี้");
  await expect(mine).toHaveCount(0);
  await expect(box.getByText("ไม่มีเครื่องที่ตรงกับตัวกรอง")).toBeVisible();
  await search.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await expect(mine).toHaveCount(1);

  await search.getByLabel("ข้อมูลรถ").fill("1กข1234"); // ไม่สนช่องว่าง
  await expect(mine).toHaveCount(1);
  await search.getByLabel("ข้อมูลรถ").fill("MR0FZ29G");
  await expect(mine).toHaveCount(1);
  await search.getByLabel("ข้อมูลรถ").fill("");

  await pick(search, "กรองเวอร์ชันแอป", "1.0.1");
  await expect(mine).toHaveCount(1);
  await pick(search, "กรองโครงการ", "(KU)");
  await expect(mine).toHaveCount(0);
  await pick(search, "กรองโครงการ", "(CU)");
  await expect(mine).toHaveCount(1);
  await pick(search, "กรองเส้นทาง", "สาย 1");
  await expect(mine).toHaveCount(1);
  await expect(count).toBeVisible();
  await search.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await expect(search.getByRole("button", { name: "ล้างตัวกรอง" })).toHaveCount(0);
});

test("จัดเรียงเครื่อง (AD-166): หัวตาราง · เรียงตาม · กลับด้าน · เวอร์ชันแบบตัวเลข · ค่าว่างอยู่ท้ายเสมอ", async ({ page }) => {
  // สองเครื่องทดสอบ: A แอป 1.0.10 ไม่ตั้งชื่อ · B แอป 1.0.9 ชื่อ "ก รถเรียง"
  const tag = uniq("E2E Sort");
  const reg = async (suffix: string, version: string) =>
    ((await (await page.request.post("/api/station/devices/register", { headers: { "x-api-key": appKey }, data: { install_id: randomUUID(), app_version: version, model: `${tag} ${suffix}` } })).json()) as { device_id: string })
      .device_id;
  const a = await reg("A", "1.0.10");
  const b = await reg("B", "1.0.9");
  expect((await page.request.patch(`/api/admin/app-installs/${b}`, { data: { label: "ก รถเรียง" } })).ok()).toBe(true);

  await page.goto("/devices");
  const box = installs(page);
  await box.getByRole("search", { name: "กรองเครื่อง" }).getByLabel("ชื่อเครื่อง").fill(tag);
  const order = () => box.getByRole("row").filter({ hasText: tag }).getByText(/แอป 1\.0\.\d+/).allTextContents();
  const rows = box.getByRole("row").filter({ hasText: tag });
  await expect(rows).toHaveCount(2);

  // เวอร์ชัน: 1.0.9 < 1.0.10 (ไม่ใช่เทียบตัวอักษร)
  await box.getByLabel("เรียงตาม").selectOption("version");
  expect((await order()).map((t) => t.match(/1\.0\.\d+/)![0])).toEqual(["1.0.9", "1.0.10"]);
  await box.getByRole("button", { name: /กดเพื่อกลับด้าน/ }).click();
  expect((await order()).map((t) => t.match(/1\.0\.\d+/)![0])).toEqual(["1.0.10", "1.0.9"]);

  // หัวตาราง "เครื่อง" = ชื่อ · เครื่องไม่มีชื่ออยู่ท้ายทั้งสองทิศ
  const nameHeader = box.getByRole("columnheader", { name: /^เครื่อง/ });
  await nameHeader.getByRole("button").click();
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  await expect(rows.first().getByTestId("install-name")).toHaveText("ก รถเรียง");
  await nameHeader.getByRole("button").click();
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  await expect(rows.first().getByTestId("install-name")).toHaveText("ก รถเรียง");
  await expect(rows.last().getByTestId("install-name")).toHaveText("ยังไม่ตั้งชื่อ");
  await expect(box.getByLabel("เรียงตาม")).toHaveValue("name");

  // ค่าเริ่มต้น = ติดต่อล่าสุดก่อน (B ลงทะเบียนทีหลัง)
  await page.reload();
  await expect(box.getByRole("columnheader", { name: /^สถานะล่าสุด/ })).toHaveAttribute("aria-sort", "descending");
  for (const id of [a, b]) await page.request.delete(`/api/admin/app-installs/${id}`);
});

test("ประวัติการเล่นโฆษณา (AD-163): แอปส่ง log → สรุปยอด → รายงานแยกตามอุปกรณ์เห็นชื่อเครื่อง · ทะเบียน", async ({ page }) => {
  const name = uniq("E2E เล่นในรถ");
  const campaignId = await createCampaign(page.request, { name, kind: "system", targets: ["CU"], creatives: [{ text: "ประกาศ" }], until: "approve" });
  const [cr] = await sql<{ id: string }>("select id from creatives where campaign_id = $1", [campaignId]);
  const startedAt = new Date(Date.now() - 5 * 60e3).toISOString();
  const logs = [1, 2, 3].map((n) => ({ client_log_id: `${name}-${n}`, ad_id: cr.id, project_code: "CU", route_id: 101, started_at: startedAt, played_ms: 10000, completed: n !== 3 }));
  const res = await page.request.post("/api/station/device/play-logs", { headers: { "x-api-key": appKey, "x-device-key": deviceKey }, data: { logs } });
  expect(await res.json()).toEqual({ accepted: 3, rejected: [] });
  const job = await page.request.get("/api/cron/rollup-plays", { headers: { authorization: `Bearer ${CRON_SECRET}` } });
  expect(job.ok()).toBe(true);

  const day = todayBkk();
  await page.goto(`/reports?from=${day}&to=${day}&groupBy=device&campaignId=${campaignId}`);
  const row = page.getByRole("row").filter({ hasText: "รถ E2E 1 · 1กข 1234" });
  await expect(row).toContainText("3");
  await expect(row).toContainText("2 (67%)");
});

test("วิเคราะห์แบตเตอรี่ (AD-170): ประวัติ → สรุปรายวัน → ตารางต่อเครื่อง + ข้อสังเกต · เลือกช่วง · CSV", async ({ page }) => {
  const [dev] = await sql<{ id: string }>("select id from app_installs where model = $1", [model]);
  // ล้างจุดที่บันทึกจริงจาก test ก่อนหน้า (แบต 15%) ให้ผลไม่ขึ้นกับเวลาที่รัน
  await sql("delete from app_battery_logs where app_install_id = $1", [dev.id]);
  // วันนี้ 06:00 เวลาไทย: ไม่เสียบไฟ 1 ชม. ลด 12 %/ชม. แล้วเสียบ USB 1 ชม. แต่แบตยังลด
  const t0 = Date.parse(`${todayBkk()}T06:00:00+07:00`);
  const values: string[] = [];
  for (let i = 0; i <= 12; i++) values.push(`('${dev.id}', '${new Date(t0 + i * 300e3).toISOString()}', ${90 - i}, false, 'none', 41, true, false)`);
  for (let j = 1; j <= 12; j++) values.push(`('${dev.id}', '${new Date(t0 + (60 + j * 5) * 60e3).toISOString()}', ${78 - j}, true, 'usb', 46, true, true)`);
  await sql(`insert into app_battery_logs (app_install_id, at, pct, charging, plugged, temp_c, on_route, dongle) values ${values.join(",")}`);
  expect((await page.request.get("/api/cron/rollup-plays", { headers: { authorization: `Bearer ${CRON_SECRET}` } })).ok()).toBe(true);

  // เมนูย่อยของอุปกรณ์ (AD-172)
  await page.goto("/devices");
  const sub = page.locator("aside").getByRole("list", { name: "เมนูย่อย อุปกรณ์" });
  await expect(sub.getByRole("link", { name: "เครื่องในรถ" })).toHaveAttribute("aria-current", "page");
  await sub.getByRole("link", { name: "วิเคราะห์แบตเตอรี่" }).click();
  await expect(page).toHaveURL(/\/devices\/battery$/);
  await expect(sub.getByRole("link", { name: "วิเคราะห์แบตเตอรี่" })).toHaveAttribute("aria-current", "page");
  await expect(sub.getByRole("link", { name: "เครื่องในรถ" })).not.toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: "วิเคราะห์แบตเตอรี่" })).toBeVisible();
  const section = page.locator("main");
  await expect(section.getByRole("link", { name: "7 วัน" })).toHaveAttribute("aria-current", "page");
  const row = section.getByRole("table", { name: "แบตเตอรี่ต่อเครื่อง" }).getByRole("row").filter({ hasText: "รถ E2E 1" });
  await expect(row.getByRole("cell")).toHaveText([/รถ E2E 1/, "12.0", "12.0", "—", "1.0 / 1.0", "60", "66", "0", "46.0"]);
  await expect(section.getByRole("list", { name: "ข้อสังเกต" })).toContainText("เสียบไฟอยู่แต่แบตยังลด");
  await expect(section.getByRole("list", { name: "ข้อสังเกต" })).toContainText("แบตร้อนถึง 45°C");
  // เจาะลึก (AD-173): เครื่องที่ควรตรวจ (เสียบ USB 55 นาทีแต่แบตลด) · อะไรทำให้แบตลด (ไม่เสียบสาย 1 ชม. ลด 12 %/ชม.)
  await expect(section.getByRole("list", { name: "เครื่องที่ควรตรวจ" }).getByRole("listitem").filter({ hasText: "รถ E2E 1" }).first()).toContainText(
    "เสียบไฟแต่แบตยังลด 55 นาที",
  );
  await expect(section.getByRole("table", { name: "แบตลดตามต่อจอหรือไม่" }).getByRole("row", { name: /ไม่ต่อจอ/ })).toContainText("12.0");
  await expect(section.getByRole("table", { name: "แบตลดตามอุณหภูมิแบต" }).getByRole("row", { name: /35–45 °C/ })).toContainText("12.0");
  // กดชื่อเครื่องในตาราง → กราฟ
  await row.getByRole("button", { name: /รถ E2E 1/ }).click();
  const fromTable = page.getByRole("dialog", { name: /แบตเตอรี่ · รถ E2E 1/ });
  await expect(fromTable.getByRole("img", { name: /กราฟแบตเตอรี่ 24 ชั่วโมง/ })).toBeVisible();
  await fromTable.getByRole("button", { name: "ปิด" }).click();
  await expect(fromTable).toHaveCount(0);

  await section.getByRole("link", { name: "วันนี้" }).click();
  await expect(page).toHaveURL(/\/devices\/battery\?days=1/);
  await expect(section.getByRole("link", { name: "วันนี้" })).toHaveAttribute("aria-current", "page");
  await expect(row).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), section.getByRole("link", { name: "CSV รายวัน" }).click()]);
  expect(download.suggestedFilename()).toBe("battery-1d.csv");

  // กดรูปแบตในตาราง → กราฟของเครื่องนั้น
  await sub.getByRole("link", { name: "เครื่องในรถ" }).click();
  await expect(page).toHaveURL(/\/devices$/);
  await installs(page).getByRole("row").filter({ hasText: model }).getByTestId("battery").click();
  const chart = page.getByRole("dialog", { name: "แบตเตอรี่ · รถ E2E 1" });
  await expect(chart.getByRole("img", { name: /กราฟแบตเตอรี่ 24 ชั่วโมง ต่ำสุด 66% สูงสุด 90%/ })).toBeVisible();
  await expect(chart.getByText("46.0 °C")).toBeVisible();
  await chart.getByText("ดูเป็นตาราง").click();
  await expect(chart.getByRole("table").getByRole("row")).toHaveCount(26); // หัว + 25 จุด
  await chart.getByRole("button", { name: "7 วัน" }).click();
  await expect(chart.getByRole("button", { name: "7 วัน" })).toHaveAttribute("aria-pressed", "true");
  await expect(chart.getByText("แต่ละจุดเป็นค่าเฉลี่ย 15 นาที")).toBeVisible();
  await chart.getByRole("button", { name: "ปิด" }).click();
  await expect(chart).toHaveCount(0);
});

test("สั่งอัพเดตโฆษณาทุกเครื่อง → แจ้งจำนวน", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/devices");
  await installs(page).getByRole("button", { name: "สั่งอัพเดตโฆษณาทุกเครื่อง" }).click();
  await expect(installs(page).getByText(/สั่งแล้ว \d+ เครื่อง/)).toBeVisible();
});

test.describe("ผู้ดูแลโครงการ CU", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เห็นเครื่องในโครงการตัวเอง · ไม่เห็น key แอป / อัปเดตแอป", async ({ page }) => {
    await page.goto("/devices");
    await expect(installs(page).getByRole("row").filter({ hasText: model })).toBeVisible();
    await expect(keys(page)).toHaveCount(0);
    await expect(releases(page)).toHaveCount(0);
  });
});

test("ลบเครื่องออกจากรายการ", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/devices");
  await installs(page).getByRole("row").filter({ hasText: model }).getByRole("button", { name: "ลบ" }).click();
  await expect(installs(page).getByRole("row").filter({ hasText: model })).toHaveCount(0);
});

test("ยกเลิก key แอป → ใช้ลงทะเบียนไม่ได้ทันที", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/devices");
  await keys(page).getByRole("listitem").filter({ hasText: "E2E key" }).getByRole("button", { name: "ยกเลิก" }).click();
  await expect(keys(page).getByRole("listitem").filter({ hasText: "E2E key" })).toContainText("ยกเลิกเมื่อ");
  const reg = await page.request.post("/api/station/devices/register", { headers: { "x-api-key": appKey }, data: { install_id: randomUUID() } });
  expect(reg.status()).toBe(401);
});

test("อัปโหลดเวอร์ชันแอป → พร้อมให้ดาวน์โหลด · versionCode ไม่สูงกว่าเดิม → แจ้งเตือน · ยกเลิกเวอร์ชัน", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/devices");
  const r = releases(page);
  const apk = { name: "app-release.apk", mimeType: "application/vnd.android.package-archive", buffer: Buffer.from(`PK-e2e-${Date.now()}`) };
  await r.locator('input[type="file"]').setInputFiles(apk);
  await r.getByRole("spinbutton").fill("500");
  await r.getByPlaceholder("เช่น 1.1").fill("9.9-e2e");
  await r.getByRole("button", { name: "อัปโหลดเวอร์ชันใหม่" }).click();
  const item = r.getByRole("listitem").filter({ hasText: "9.9-e2e" });
  await expect(item.getByRole("link", { name: "ดาวน์โหลด APK" })).toBeVisible();
  await expect(r).toContainText("9.9-e2e (500)");

  await r.locator('input[type="file"]').setInputFiles(apk);
  await r.getByRole("spinbutton").fill("400");
  await r.getByPlaceholder("เช่น 1.1").fill("old");
  // ช่อง min ของ browser กันไว้ก่อน — ส่งตรงไป API เพื่อตรวจฝั่งเซิร์ฟเวอร์
  const low = await page.request.post("/api/admin/app-releases/upload-url", { data: { versionCode: 400, versionName: "old", bytes: 10 } });
  expect(low.status()).toBe(409);

  // อัปเดตแอปจากเว็บ (AD-169): เครื่องเก่าขึ้น "มีเวอร์ชันใหม่" · สั่งต่อเครื่อง/ทุกเครื่อง · แอปรายงาน "รอกดติดตั้ง" / ติดตั้งไม่สำเร็จ
  const k = await (await page.request.post("/api/admin/app-keys", { data: { label: "E2E update" } })).json();
  const oldModel = uniq("E2E Old");
  const dev = (await (await page.request.post("/api/station/devices/register", { headers: { "x-api-key": k.apiKey }, data: { install_id: randomUUID(), app_version: "1.0.1", model: oldModel } })).json()) as {
    device_id: string;
    device_key: string;
  };
  await page.reload();
  const box = installs(page);
  const oldRow = box.getByRole("row").filter({ hasText: oldModel });
  await expect(oldRow.getByTestId("update-status")).toContainText("มีเวอร์ชันใหม่ 9.9-e2e");
  await expect(oldRow.getByTestId("update-status")).toContainText("ต้องกดติดตั้งที่เครื่อง");
  await oldRow.getByRole("button", { name: "สั่งอัปเดตแอป" }).click();
  await expect(oldRow.getByText(/^สั่งอัปเดตแอป \d/)).toBeVisible();
  await box.getByRole("button", { name: /^สั่งอัปเดตแอปเป็น 9\.9-e2e \(\d+ เครื่อง\)$/ }).click();
  await expect(box.getByText(/สั่งอัปเดตแอปแล้ว \d+ เครื่อง/)).toBeVisible();
  // แอปรุ่นใหม่รายงาน: ดาวน์โหลดแล้วรอกด → ติดตั้งไม่สำเร็จ
  const report = (h: Record<string, string>) =>
    page.request.get("/api/station/device/state", { headers: { "x-api-key": k.apiKey, "x-device-key": dev.device_key, "x-app-version-code": "28", ...h } });
  await report({ "x-update-ready": "500" });
  await page.reload();
  await expect(oldRow.getByTestId("update-status")).toContainText("ดาวน์โหลดแล้ว รอคนขับกดติดตั้ง");
  await report({ "x-update-ready": "500", "x-update-error": encodeURIComponent("ติดตั้งไม่สำเร็จ: INSTALL_FAILED_TEST") });
  await page.reload();
  await expect(oldRow.getByTestId("update-status")).toContainText("ติดตั้งไม่สำเร็จ: ติดตั้งไม่สำเร็จ: INSTALL_FAILED_TEST");
  await page.request.delete(`/api/admin/app-installs/${dev.device_id}`);

  await item.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(item.getByRole("button", { name: "ยกเลิก" })).toHaveCount(0);
});
