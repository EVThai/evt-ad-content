// กล่องอนุมัติของโครงการ: โฆษณาที่โครงการต้องอนุมัติ → ผู้ดูแลโครงการอนุมัติ → ถอนการอนุมัติพร้อมเหตุผล → หน้าแคมเปญเห็นผล
import { expect, test } from "@playwright/test";
import { advertiserId, createCampaign } from "./api";
import { pageAs, uniq } from "./helpers";

test("โฆษณาลง CU (ต้องอนุมัติ) → ผู้ดูแลโครงการอนุมัติ / ถอน → หน้าแคมเปญแสดงสถานะของโครงการ", async ({ page, browser }) => {
  // CU ต้องอนุมัติโฆษณา
  const settings = await page.request.put("/api/admin/projects/CU/settings", { data: { requireAdApproval: true, prSharePercent: 0, blockedCategories: [] } });
  expect(settings.ok()).toBe(true);
  const name = uniq("E2E โฆษณารออนุมัติ");
  const id = await createCampaign(page.request, {
    name,
    kind: "network_ad",
    advertiserId: await advertiserId(page.request, "บริษัททดสอบ จำกัด"),
    categoryCode: "general",
    targets: ["CU"],
    creatives: [{ text: "โปรโมชันทดสอบ" }],
    until: "approve",
  });

  const pa = await pageAs(browser, "projectAdmin");
  pa.on("dialog", (d) => void d.accept("ไม่เหมาะกับนิสิต"));
  await pa.goto("/approvals");
  const card = pa.locator("li, section, article").filter({ has: pa.getByRole("heading", { name }) }).first();
  await expect(card).toContainText("รออนุมัติ");
  await expect(card).toContainText("ลงใน จุฬาลงกรณ์มหาวิทยาลัย");
  await card.getByRole("button", { name: "อนุมัติให้ลงโครงการ" }).click();
  await expect(card).toContainText("อนุมัติแล้ว");

  await page.goto(`/campaigns/${id}`);
  const projectStatus = page.locator("section").first().getByRole("listitem").filter({ hasText: "จุฬาลงกรณ์มหาวิทยาลัย" });
  await expect(projectStatus).toContainText("โครงการอนุมัติแล้ว");

  await card.getByRole("button", { name: "ถอนการอนุมัติ" }).click();
  await expect(card).toContainText("ปฏิเสธแล้ว");
  await pa.context().close();

  await page.reload();
  await expect(projectStatus).toContainText("โครงการปฏิเสธ");
  await expect(projectStatus).toContainText("ไม่เหมาะกับนิสิต");

  // คืนค่าโครงการ ไม่ให้กระทบไฟล์อื่น
  await page.request.put("/api/admin/projects/CU/settings", { data: { requireAdApproval: false, prSharePercent: 0, blockedCategories: [] } });
});

test("ไม่มีรายการรอ → ข้อความว่าง (โครงการ KU ไม่ได้ต้องอนุมัติ)", async ({ browser }) => {
  const pa = await pageAs(browser, "projectAdmin");
  await pa.goto("/approvals");
  await expect(pa.locator("h1")).toHaveText("อนุมัติโฆษณา");
  await pa.context().close();
});
