// หน้าอุปกรณ์ (เครื่องในรถเป็นตาราง หนึ่งเครื่องต่อแถว): key แอป (ออก/ยกเลิก) · เครื่องที่ลงทะเบียนเองผ่าน API (ตั้งชื่อ/โครงการ/เส้นทาง/สั่งอัพเดต/ปิด-เปิด/ลบ)
// · อัปโหลดเวอร์ชันแอป (APK) / versionCode ต่ำ / ยกเลิก · สิทธิ์ของผู้ดูแลโครงการ
import { randomUUID } from "crypto";
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./env";
import { combobox, pick, uniq } from "./helpers";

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
  await expect(installs(page).getByRole("columnheader")).toHaveText(["เครื่อง", "ข้อมูลรถ", "สถานะล่าสุด", "กำหนดจากเว็บ", "จัดการ"]);
  await expect(item.getByText("ใช้งานอยู่", { exact: true })).toBeVisible();
  // รอให้บันทึก (PATCH) เสร็จก่อนโหลดหน้าใหม่ — ไม่งั้น reload ตัดคำขอทิ้ง
  const saved = () => page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/admin/app-installs/"));
  await item.getByLabel("ชื่อเครื่อง").fill("รถ E2E 1");
  await Promise.all([saved(), item.getByLabel("ชื่อเครื่อง").press("Enter")]);
  await page.reload();
  const named = installs(page).getByRole("row").filter({ hasText: model });
  await expect(named.getByLabel("ชื่อเครื่อง")).toHaveValue("รถ E2E 1");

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
  await row.getByLabel("เลข Chassis").fill("mr0fz29g001234567");
  await expect(row.getByLabel("เลข Chassis")).toHaveValue("MR0FZ29G001234567");
  await Promise.all([saved(), row.getByLabel("เลข Chassis").press("Enter")]);
  await page.reload();
  await expect(installs(page).getByRole("row").filter({ hasText: model }).getByLabel("เลข Chassis")).toHaveValue("MR0FZ29G001234567");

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

  await item.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(item.getByRole("button", { name: "ยกเลิก" })).toHaveCount(0);
});
