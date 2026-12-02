// แคมเปญ: แก้ร่าง · ค้นหาในรายการ · ลบร่าง · พื้นที่ระดับสาย/ป้าย + ลบ · workflow ทุกปุ่ม (ปฏิเสธพร้อมเหตุผล/ถอน/หยุด/เล่นต่อ/จบ)
// · ตั้งค่าการเล่นของสื่อ (วินาที/ลำดับ/ปิดใช้/ลบ)
import { expect, test, type Page } from "@playwright/test";
import { advertiserId, createCampaign, uploadImage } from "./api";
import { pageAs, pick, section, uniq } from "./helpers";

const status = (page: Page) => page.locator("h1 + span");

test("สร้างโฆษณา → แก้ชื่อ → ค้นหาเจอในรายการ → ลบร่าง", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const name = uniq("E2E โฆษณาร้านกาแฟ");
  await page.goto("/campaigns/new");
  await page.getByLabel("ชื่อแคมเปญ").fill(name);
  await pick(page, "ประเภท", "โฆษณา");
  await pick(page, "ผู้ลงโฆษณา", "บริษัททดสอบ จำกัด");
  await pick(page, "หมวด", "อาหารและเครื่องดื่ม");
  await page.getByRole("button", { name: "สร้างร่าง" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[0-9a-f-]{36}$/);
  const url = new URL(page.url()).pathname;
  await expect(status(page)).toHaveText("ร่าง");

  await page.getByLabel("ชื่อแคมเปญ").fill(`${name} (แก้)`);
  await page.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expect(page.getByRole("heading", { name: `${name} (แก้)` })).toBeVisible();

  await page.goto("/campaigns");
  await page.getByPlaceholder("ค้นหาแคมเปญ ผู้ลงโฆษณา โครงการ หรือสถานะ").fill(`${name} (แก้)`);
  await expect(page.getByRole("link", { name: `${name} (แก้)` })).toBeVisible();
  await expect(page.getByText(/^พบ 1 จาก/)).toBeVisible();

  await page.goto(url);
  await page.getByRole("button", { name: "ลบร่าง" }).click();
  await expect(page).toHaveURL("/campaigns");
  await expect(page.getByRole("link", { name: `${name} (แก้)` })).toHaveCount(0);
});

test("พื้นที่แสดงระดับสายและป้าย แล้วลบออก", async ({ page }) => {
  const id = await createCampaign(page.request, { name: uniq("E2E พื้นที่"), kind: "system" });
  await page.goto(`/campaigns/${id}`);
  const targets = section(page, "พื้นที่แสดง");
  await pick(targets, "โครงการ", "(CU)");
  await pick(targets, "ขอบเขต", "สาย");
  await pick(targets, "สาย", "สาย 1");
  await targets.getByRole("button", { name: "เพิ่มพื้นที่" }).click();
  await expect(targets.getByRole("listitem").filter({ hasText: "สาย 1" })).toBeVisible();

  await pick(targets, "ขอบเขต", "ป้าย");
  await pick(targets, "ป้าย", "หอประชุม");
  await targets.getByRole("button", { name: "เพิ่มพื้นที่" }).click();
  await expect(targets.getByRole("listitem").filter({ hasText: "หอประชุม" })).toBeVisible();

  await targets.getByRole("listitem").filter({ hasText: "สาย 1" }).getByRole("button", { name: "ลบ" }).click();
  await expect(targets.getByRole("listitem").filter({ hasText: "สาย 1" })).toHaveCount(0);
  await expect(targets.getByRole("listitem").filter({ hasText: "หอประชุม" })).toBeVisible();
});

test("ผู้อนุมัติปฏิเสธพร้อมเหตุผล → แก้แล้วส่งใหม่ → อนุมัติ → หยุด → เล่นต่อ → จบ", async ({ page, browser }) => {
  const id = await createCampaign(page.request, { name: uniq("E2E workflow"), kind: "system", targets: ["CU"], creatives: [{ text: "ข้อความทดสอบ" }], until: "submit" });

  const approver = await pageAs(browser, "approver");
  approver.on("dialog", (d) => void d.accept("ข้อความยังไม่ชัด"));
  await approver.goto(`/campaigns/${id}`);
  await expect(status(approver)).toHaveText("รออนุมัติ");
  await approver.getByRole("button", { name: "ปฏิเสธ", exact: true }).click();
  await expect(status(approver)).toHaveText("ถูกปฏิเสธ");
  await expect(approver.getByText("ข้อความยังไม่ชัด")).toBeVisible();

  page.on("dialog", (d) => void d.accept());
  await page.goto(`/campaigns/${id}`);
  await expect(page.getByText(/หมายเหตุจากผู้อนุมัติ:/)).toBeVisible();
  await page.getByLabel("ชื่อแคมเปญ").fill(`${await page.getByLabel("ชื่อแคมเปญ").inputValue()} v2`);
  await page.getByRole("button", { name: "บันทึก", exact: true }).click();
  await page.getByRole("button", { name: "ส่งขออนุมัติ" }).click();
  await expect(status(page)).toHaveText("รออนุมัติ");

  await approver.reload();
  await approver.getByRole("button", { name: "อนุมัติ", exact: true }).click();
  await expect(status(approver)).toHaveText("อนุมัติแล้ว");
  await approver.context().close();

  await page.reload();
  await page.getByRole("button", { name: "หยุดชั่วคราว" }).click();
  await expect(status(page)).toHaveText("หยุดชั่วคราว");
  await page.getByRole("button", { name: "เล่นต่อ" }).click();
  await expect(status(page)).toHaveText("อนุมัติแล้ว");
  await page.getByRole("button", { name: "จบแคมเปญ" }).click();
  await expect(status(page)).toHaveText("จบแล้ว");
  await expect(page.getByRole("button", { name: "เล่นต่อ" })).toHaveCount(0);
});

test("ส่งแล้วถอนกลับเป็นร่าง", async ({ page }) => {
  const id = await createCampaign(page.request, { name: uniq("E2E ถอน"), kind: "system", targets: ["CU"], creatives: [{ text: "x" }], until: "submit" });
  await page.goto(`/campaigns/${id}`);
  await page.getByRole("button", { name: "ถอนกลับเป็นร่าง" }).click();
  await expect(status(page)).toHaveText("ร่าง");
});

test("ส่งขออนุมัติไม่ได้ถ้ายังไม่มีพื้นที่/สื่อ → แจ้งสิ่งที่ขาด", async ({ page }) => {
  const id = await createCampaign(page.request, { name: uniq("E2E ไม่ครบ"), kind: "system" });
  await page.goto(`/campaigns/${id}`);
  await page.getByRole("button", { name: "ส่งขออนุมัติ" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "ยังไม่มี" });
  await expect(alert).toContainText("พื้นที่แสดง");
  await expect(alert).toContainText("สื่อที่เปิดใช้");
});

test("ตั้งค่าการเล่นของสื่อ: เวลาแสดง · เรียงลำดับ · ปิดใช้ · ลบ", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const adv = await advertiserId(page.request, "จุฬาลงกรณ์มหาวิทยาลัย");
  const a = await uploadImage(page.request, adv, `e2e-a-${Date.now().toString(36)}.png`);
  const b = await uploadImage(page.request, adv, `e2e-b-${Date.now().toString(36)}.png`);
  const id = await createCampaign(page.request, {
    name: uniq("E2E การเล่น"),
    kind: "project_pr",
    ownerProjectCode: "CU",
    targets: ["CU"],
    creatives: [{ mediaId: a.id }, { mediaId: b.id }],
  });
  await page.goto(`/campaigns/${id}`);
  const creatives = section(page, "สื่อที่เล่น");
  const items = creatives.getByRole("listitem");
  await expect(items.nth(0)).toContainText(a.name);

  const secA = items.nth(0).getByRole("spinbutton");
  await secA.fill("12");
  await secA.press("Enter");
  await expect(items.nth(0).getByText("(ตามสื่อ)")).toHaveCount(0);
  await page.reload();
  await expect(creatives.getByRole("listitem").nth(0).getByRole("spinbutton")).toHaveValue("12");

  await creatives.getByRole("listitem").nth(0).getByRole("button", { name: "เลื่อนลง" }).click();
  await expect(creatives.getByRole("listitem").nth(0)).toContainText(b.name);
  await expect(creatives.getByRole("listitem").nth(1)).toContainText(a.name);

  const rowA = creatives.getByRole("listitem").filter({ hasText: a.name });
  await rowA.getByRole("button", { name: "ปิดใช้" }).click();
  await expect(rowA.getByText("ปิดใช้", { exact: true }).first()).toBeVisible();
  await expect(rowA.getByRole("button", { name: "เปิดใช้" })).toBeVisible();

  await creatives.getByRole("listitem").filter({ hasText: b.name }).getByRole("button", { name: "ลบ" }).click();
  await expect(creatives.getByRole("listitem").filter({ hasText: b.name })).toHaveCount(0);
});
