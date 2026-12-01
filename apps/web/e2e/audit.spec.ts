// บันทึกการใช้งาน (AD-156): ตัวกรอง · ค่าเดิม → ค่าใหม่ · CSV · ผู้ดูแลโครงการเห็นเฉพาะโครงการตัวเอง
// สร้างข้อมูลผ่าน API ใน test เอง ไม่พึ่งลำดับของไฟล์อื่น
import { expect, test } from "@playwright/test";
import { pageAs, uniq } from "./helpers";

const base = { kind: "project_pr", startDate: "2026-12-01" };

test("แก้แคมเปญ → เห็นในบันทึก กดดูค่าเดิม → ค่าใหม่ได้ · ส่งออก CSV", async ({ page }) => {
  const name = uniq("E2E บันทึก");
  const created = await page.request.post("/api/admin/campaigns", { data: { ...base, name, ownerProjectCode: "CU" } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const put = await page.request.put(`/api/admin/campaigns/${id}`, { data: { ...base, name: `${name} แก้`, ownerProjectCode: "CU", dailyStart: "08:00", dailyEnd: "18:00" } });
  expect(put.status()).toBe(200);

  await page.goto("/audit?hideAuth=1&entity=campaign");
  const row = page.getByRole("row").filter({ hasText: `${name} แก้` }).filter({ hasText: "แก้ไข" });
  await expect(row).toHaveCount(1);
  await row.locator("summary").click();
  const changes = row.locator("table");
  await expect(changes.getByRole("row").filter({ hasText: "ชื่อ" })).toContainText(name);
  await expect(changes.getByRole("row").filter({ hasText: "เวลาเริ่มในวัน" })).toContainText("08:00");

  // คำค้น
  await page.getByLabel("ค้นหา").fill(name);
  await page.getByRole("button", { name: "ค้นหา" }).click();
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(2); // สร้าง + แก้ไข

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^audit-.*\.csv$/);
});

test("ผู้ดูแลโครงการ CU ไม่เห็นบันทึกของโครงการ KU", async ({ page, browser }) => {
  const name = uniq("E2E เกษตร");
  expect((await page.request.post("/api/admin/campaigns", { data: { ...base, name, ownerProjectCode: "KU" } })).status()).toBe(201);
  await page.goto(`/audit?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(1);

  const pa = await pageAs(browser, "projectAdmin");
  await pa.goto(`/audit?q=${encodeURIComponent(name)}`);
  await expect(pa.getByText("ไม่พบบันทึกตามเงื่อนไขนี้")).toBeVisible();
  await expect(pa.getByText("คุณเห็นเฉพาะบันทึกของโครงการที่ดูแล")).toBeVisible();
  await pa.context().close();
});
