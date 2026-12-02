// หน้าตัวอย่างจอในรถ (KU — แยกจาก campaign-flow ที่ใช้ CU): จำนวนรายการ · ก่อนหน้า/ถัดไป · หยุด/เล่น · เลือกวันที่ / กลับวันนี้
import { expect, test } from "@playwright/test";
import { advertiserId, createCampaign, uploadImage } from "./api";
import { uniq } from "./helpers";

test("เล่นวนสื่อของโครงการ + ปุ่มควบคุม + เลือกวันที่ก่อนเริ่มแคมเปญ = ไม่มีโฆษณา", async ({ page }) => {
  const adv = await advertiserId(page.request, "มหาวิทยาลัยเกษตรศาสตร์");
  const a = await uploadImage(page.request, adv);
  const b = await uploadImage(page.request, adv);
  await createCampaign(page.request, {
    name: uniq("E2E ตัวอย่าง KU"),
    kind: "project_pr",
    ownerProjectCode: "KU",
    targets: ["KU"],
    creatives: [{ mediaId: a.id }, { mediaId: b.id }],
    until: "approve",
  });

  await page.goto("/projects/KU/preview");
  await expect(page.getByText(/วันนี้ขึ้น 2 รายการ · ทั้งหมดที่ส่งให้แอป 2 รายการ/)).toBeVisible();
  const frame = page.locator("img[src*='/api/admin/projects/KU/preview-media/']").first();
  const first = await frame.getAttribute("src");
  await page.getByRole("button", { name: "ถัดไป" }).click();
  await expect.poll(() => page.locator("img[src*='/preview-media/']").first().getAttribute("src")).not.toBe(first);
  await page.getByRole("button", { name: "ก่อนหน้า" }).click();
  await expect.poll(() => page.locator("img[src*='/preview-media/']").first().getAttribute("src")).toBe(first);

  await page.getByRole("button", { name: "หยุด" }).click();
  await expect(page.getByRole("button", { name: "เล่น" })).toBeVisible();
  await page.getByRole("button", { name: "เล่น" }).click();

  await page.getByLabel("วันที่").fill("2020-01-01");
  await expect(page.getByText(/ไม่มีโฆษณาในวันนี้/)).toBeVisible();
  await expect(page.getByText(/วันนี้ขึ้น 0 รายการ/)).toBeVisible();
  await page.getByRole("button", { name: "วันนี้" }).click();
  await expect(page.getByText(/วันนี้ขึ้น 2 รายการ/)).toBeVisible();
});
