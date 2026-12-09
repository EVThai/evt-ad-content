// รายงาน PoP: ยอดเล่นแยกตามแคมเปญ/อุปกรณ์/วัน/โครงการ · กรอง · CSV · ช่วงวันที่ผิด · ผู้ดูแลโครงการเห็นเฉพาะโครงการตัวเอง
// ยอดเล่นปกติมาจากอุปกรณ์ → ใส่ตาราง play_daily ตรงๆ (สรุปรายวันที่งาน rollup สร้าง)
import { expect, test } from "@playwright/test";
import { createCampaign, sql, todayBkk } from "./api";
import { authFile } from "./env";
import { pick, uniq } from "./helpers";

const name = uniq("E2E รายงาน");
const day = todayBkk();

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("admin") });
  const id = await createCampaign(ctx.request, { name, kind: "system", targets: ["CU", "KU"], creatives: [{ text: "ประกาศ" }], until: "approve" });
  await ctx.close();
  const [cr] = await sql<{ id: string }>("select id from creatives where campaign_id = $1", [id]);
  const devs = await sql<{ id: string }>(
    `insert into devices (code, type, project_code, key_hash) values ('E2E-CU-' || $1, 'announcer', 'CU', md5(random()::text)), ('E2E-KU-' || $1, 'announcer', 'KU', md5(random()::text)) returning id`,
    [Date.now().toString(36)],
  );
  await sql("insert into play_daily (day, device_id, creative_id, plays, completed_plays, total_ms) values ($1, $2, $4, 30, 25, 300000), ($1, $3, $4, 10, 10, 100000)", [
    day,
    devs[0].id,
    devs[1].id,
    cr.id,
  ]);
});

test("แยกตามแคมเปญ: รวมทุกอุปกรณ์ · แยกตามอุปกรณ์ / โครงการ · กรองโครงการ · CSV", async ({ page }) => {
  await page.goto(`/reports?from=${day}&to=${day}`);
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("40");
  await expect(row).toContainText("35");
  await expect(row).toContainText("2"); // อุปกรณ์

  await pick(page, "แยกตาม", "อุปกรณ์");
  await page.getByRole("button", { name: "ดูรายงาน" }).click();
  await expect(page).toHaveURL(/groupBy=device/);
  await expect(page.getByRole("row").filter({ hasText: /^E2E-CU-/ }).first()).toContainText("30");

  await pick(page, "แยกตาม", "โครงการ");
  await pick(page, "โครงการ", "(KU)");
  await page.getByRole("button", { name: "ดูรายงาน" }).click();
  await expect(page.getByRole("row").filter({ hasText: "มหาวิทยาลัยเกษตรศาสตร์" })).toContainText("10");
  await expect(page.getByRole("row").filter({ hasText: "จุฬาลงกรณ์มหาวิทยาลัย" })).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toBe(`pop-project-${day}-${day}.csv`);
});

test("แยกตามผู้ลงโฆษณา / โฆษณา (AD-165): ผู้ลงโฆษณา → โฆษณา → แยกโครงการ · เวลาเป็นนาที · CSV", async ({ page }) => {
  await page.goto(`/reports?from=${day}&to=${day}`);
  await pick(page, "แยกตาม", "ผู้ลงโฆษณา");
  await page.getByRole("button", { name: "ดูรายงาน" }).click();
  await expect(page).toHaveURL(/groupBy=ad/);
  const table = page.getByRole("table", { name: "รายงานตามผู้ลงโฆษณา" });
  await expect(table.getByRole("columnheader")).toHaveText(["ผู้ลงโฆษณา / โฆษณา / โครงการ", "เล่น (ครั้ง)", "เล่นจบ", "เวลาเล่น (นาที)", "อุปกรณ์"]);
  // โฆษณาชิ้น "ประกาศ" ของแคมเปญนี้: รวม 40 ครั้ง 6.7 นาที 2 อุปกรณ์ → CU 30 / KU 10
  const ad = table.locator('tr[data-level="ad"]').filter({ hasText: `แคมเปญ ${name}` });
  await expect(ad).toHaveCount(1);
  await expect(ad.getByRole("cell")).toHaveText([/ประกาศ/, "40", "35 (88%)", "6.7", "2"]);
  const projects = ad.locator('xpath=following-sibling::tr[@data-level="project"][position() <= 2]');
  await expect(projects.nth(0).getByRole("cell")).toHaveText([/จุฬาลงกรณ์มหาวิทยาลัย/, "30", "25 (83%)", "5.0", "1"]);
  await expect(projects.nth(1).getByRole("cell")).toHaveText([/มหาวิทยาลัยเกษตรศาสตร์/, "10", "10 (100%)", "1.7", "1"]);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toBe(`pop-ad-${day}-${day}.csv`);
});

test("ช่วงวันที่กลับด้าน → แจ้งเตือน · ไม่มีข้อมูล → ข้อความว่าง", async ({ page }) => {
  await page.goto("/reports?from=2026-12-31&to=2026-01-01");
  await expect(page.getByRole("alert").filter({ hasText: "วันเริ่มต้องไม่หลังวันสิ้นสุด" })).toBeVisible();
  await page.goto("/reports?from=2020-01-01&to=2020-01-02");
  await expect(page.getByText("ไม่มีข้อมูลการเล่นในช่วงนี้")).toBeVisible();
});

test.describe("ผู้ดูแลโครงการ CU", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เห็นเฉพาะอุปกรณ์ของ CU", async ({ page }) => {
    await page.goto(`/reports?from=${day}&to=${day}&groupBy=device`);
    await expect(page.getByRole("row").filter({ hasText: /^E2E-CU-/ }).first()).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: /^E2E-KU-/ })).toHaveCount(0);
  });
});
