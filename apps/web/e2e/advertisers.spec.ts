// ผู้ลงโฆษณา / คลังสื่อ: เพิ่ม · ชื่อซ้ำ · แก้ชื่อ · ปิด-เปิดใช้ · ค้นหา · ของโครงการแก้ไม่ได้ · เวลาแสดงภาพ · ลบสื่อ · ประวัติ · สิทธิ์
import { expect, test, type Page } from "@playwright/test";
import { advertiserId, uploadImage } from "./api";
import { authFile } from "./env";
import { formAlert, uniq } from "./helpers";

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });

test("เพิ่ม · ชื่อซ้ำไม่ได้ · แก้ชื่อ · ปิด/เปิดใช้ · ค้นหา", async ({ page }) => {
  const name = uniq("E2E บริษัท");
  await page.goto("/advertisers");
  await page.getByLabel("ชื่อองค์กรผู้ลงโฆษณา").fill(name);
  await page.getByRole("button", { name: "เพิ่ม", exact: true }).click();
  await expect(row(page, name)).toBeVisible();

  await page.getByLabel("ชื่อองค์กรผู้ลงโฆษณา").fill(name);
  await page.getByRole("button", { name: "เพิ่ม", exact: true }).click();
  await expect(formAlert(page)).toContainText("มีผู้ลงโฆษณาชื่อนี้แล้ว");

  await row(page, name).getByRole("button", { name: "แก้ชื่อ" }).click();
  await page.getByLabel("ชื่อใหม่").fill(`${name} แก้`);
  await page.getByRole("button", { name: "บันทึก", exact: true }).click();
  const renamed = row(page, `${name} แก้`);
  await expect(renamed).toBeVisible();

  await renamed.getByRole("button", { name: "ปิดใช้" }).click();
  await expect(renamed.getByRole("button", { name: "เปิดใช้" })).toBeVisible();
  await renamed.getByRole("button", { name: "เปิดใช้" }).click();
  await expect(renamed.getByRole("button", { name: "ปิดใช้" })).toBeVisible();

  await page.getByLabel("ค้นหาผู้ลงโฆษณาหรือรหัสโครงการ").fill(`${name} แก้`);
  await expect(page.getByText(/^พบ 1 จาก \d+/)).toBeVisible();
});

test("ผู้ลงโฆษณาของโครงการ / ประกาศระบบ: มีป้ายกำกับ และแก้ชื่อ/ปิดใช้ไม่ได้", async ({ page }) => {
  await page.goto("/advertisers");
  const cu = row(page, "จุฬาลงกรณ์มหาวิทยาลัย");
  await expect(cu.getByText("โครงการ", { exact: true })).toBeVisible();
  await expect(cu.getByRole("button", { name: "แก้ชื่อ" })).toHaveCount(0);
  await expect(cu.getByRole("button", { name: "ปิดใช้" })).toHaveCount(0);
});

test("คลังสื่อ: แก้เวลาแสดงภาพ · ลบสื่อที่ไม่ได้ใช้ · ประวัติท้ายหน้า", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const adv = await advertiserId(page.request, "บริษัททดสอบ จำกัด");
  const media = await uploadImage(page.request, adv);
  await page.goto(`/advertisers/${adv}`);
  const r = page.getByRole("row").filter({ hasText: media.name });
  await expect(r).toContainText("พร้อมใช้");
  const seconds = page.getByLabel(`เวลาแสดง ${media.name} (วินาที)`);
  await expect(seconds).toHaveValue("10");
  await seconds.fill("15");
  await seconds.press("Enter");
  await expect.poll(async () => (await page.request.get("/api/admin/media")).json().then((b: { media: { id: string; durationMs: number }[] }) => b.media.find((m) => m.id === media.id)?.durationMs)).toBe(15000);
  await page.reload();
  await expect(page.getByLabel(`เวลาแสดง ${media.name} (วินาที)`)).toHaveValue("15");

  const preview = await page.request.get(`/api/admin/media/${media.id}/preview`, { maxRedirects: 0 });
  expect(preview.status()).toBe(302);

  // ตารางแรก = คลังสื่อ (ตารางประวัติท้ายหน้าก็มีชื่อไฟล์ในบันทึกการลบ)
  const library = page.locator("table").first();
  await library.getByRole("row").filter({ hasText: media.name }).getByRole("button", { name: "ลบ" }).click();
  // คลังว่างแล้วตารางหายไป — ตรวจจาก API แทน
  await expect.poll(async () => ((await (await page.request.get(`/api/admin/media?advertiserId=${adv}`)).json()) as { media: { id: string }[] }).media.some((m) => m.id === media.id)).toBe(false);

  const history = page.locator("section").filter({ has: page.getByRole("heading", { name: "ประวัติ", exact: true }) });
  await expect(history.getByText(/เวลาแสดงภาพ 10 → 15 วินาที/)).toBeVisible();
  await expect(history.getByText("ลบ", { exact: true }).first()).toBeVisible();
});

test.describe("ฝ่ายขาย", () => {
  test.use({ storageState: authFile("sales") });
  test("เพิ่มผู้ลงโฆษณาได้ · ไม่เห็นส่วนประวัติ (ไม่มีสิทธิ์บันทึกการใช้งาน)", async ({ page }) => {
    const name = uniq("E2E ร้านค้า");
    await page.goto("/advertisers");
    await page.getByLabel("ชื่อองค์กรผู้ลงโฆษณา").fill(name);
    await page.getByRole("button", { name: "เพิ่ม", exact: true }).click();
    await expect(row(page, name)).toBeVisible();
    await row(page, name).getByRole("link", { name: "คลังสื่อ" }).click();
    await expect(page.getByText("ยังไม่มีสื่อ")).toBeVisible();
    await expect(page.getByRole("heading", { name: "ประวัติ", exact: true })).toHaveCount(0);
  });
});

test.describe("ผู้ดูแลโครงการ CU", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เห็นเฉพาะผู้ลงโฆษณาของโครงการตัวเอง · เพิ่มไม่ได้", async ({ page }) => {
    await page.goto("/advertisers");
    await expect(row(page, "จุฬาลงกรณ์มหาวิทยาลัย")).toBeVisible();
    await expect(row(page, "มหาวิทยาลัยเกษตรศาสตร์")).toHaveCount(0);
    await expect(row(page, "บริษัททดสอบ จำกัด")).toHaveCount(0);
    await expect(page.getByLabel("ชื่อองค์กรผู้ลงโฆษณา")).toHaveCount(0);
  });
});
