// เพลงพื้นหลัง (AD-177): อัปโหลด (ความยาว/sha256 อ่านใน browser) · ฟังตัวอย่าง · เลือกโครงการ · เรียงลำดับ · แก้ชื่อ/สิทธิ์ · ลบ
// ตรวจผลที่แอปได้ผ่าน GET /api/station/projects/:code/music · ผู้ดูแลระบบเท่านั้น (เมนูตามบทบาทอยู่ใน roles.spec.ts)
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./env";
import { uniq } from "./helpers";

test.describe.configure({ mode: "serial" });

/** MP3 เงียบ (MPEG-1 Layer III 128 kbps 44.1 kHz mono) — frames เปล่าถอดรหัสเป็นความเงียบ · 200 frames ≈ 5.2 วินาที */
function silentMp3(frames = 200) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

const first = uniq("เพลง E2E ก");
const second = uniq("เพลง E2E ข");
let appKey = "";

const tracks = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "เพลงทั้งหมด" }) });
const row = (page: Page, title: string) => tracks(page).getByTestId("music-track").filter({ has: page.getByTestId("music-title").getByText(title, { exact: true }) });
const playlist = (page: Page, code: string) => page.getByTestId(`playlist-${code}`);
const saved = (page: Page, method: string) => page.waitForResponse((r) => r.request().method() === method && r.url().includes("/api/admin/music/") && r.ok());

async function appMusic(page: Page, code = "CU") {
  const res = await page.request.get(`/api/station/projects/${code}/music`, { headers: { "x-api-key": appKey } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { project_code: string; tracks: { track_id: string; title: string; mime: string; bytes: number; sha256: string; duration_ms: number; media_url: string }[] };
}

async function upload(page: Page, title: string, file: string) {
  const form = page.locator("section").filter({ has: page.getByRole("heading", { name: "อัปโหลดเพลง" }) });
  await form.locator('input[type="file"]').setInputFiles({ name: file, mimeType: "audio/mpeg", buffer: silentMp3() });
  await expect(form.getByLabel("ชื่อเพลง")).toHaveValue(file.replace(/\.mp3$/, ""));
  await form.getByLabel("ชื่อเพลง").fill(title);
  await form.getByLabel("ที่มาของสิทธิ์เปิดในที่สาธารณะ").fill("royalty-free จาก E2E license #1");
  await form.getByRole("button", { name: "อัปโหลดเพลง" }).click();
  await expect(row(page, title)).toBeVisible();
}

test("ออก key แอปไว้ตรวจผลที่แอปได้ · โครงการที่ยังไม่มีเพลงได้ tracks ว่าง", async ({ page }) => {
  const res = await page.request.post("/api/admin/app-keys", { data: { label: "E2E music" } });
  expect(res.status()).toBe(201);
  appKey = ((await res.json()) as { apiKey: string }).apiKey;
  expect(await appMusic(page)).toEqual({ project_code: "CU", tracks: [] });
});

test("อัปโหลดเพลง → ความยาว/ขนาด/ตัวอย่าง · ต้องมีที่มาของสิทธิ์", async ({ page }) => {
  await page.goto("/music");
  await expect(page.getByRole("heading", { name: "เพลง", exact: true })).toBeVisible();
  await upload(page, first, "e2e-song-a.mp3");
  const r = row(page, first);
  await expect(r).toContainText("0:05");
  await expect(r).toContainText("0.1 MB");
  await expect(r.getByTestId("music-license")).toHaveText("สิทธิ์: royalty-free จาก E2E license #1");
  const audio = r.locator("audio");
  await expect(audio).toHaveAttribute("src", /^\/api\/admin\/music\/[0-9a-f-]{36}\/file$/);
  // ตัวอย่างโหลดได้ (redirect ไปที่เก็บไฟล์)
  const preview = await page.request.get((await audio.getAttribute("src"))!);
  expect(preview.status()).toBe(200);
  expect(preview.headers()["content-type"]).toBe("audio/mpeg");

  await upload(page, second, "e2e-song-b.mp3");

  // ไม่มีที่มาของสิทธิ์ — API ปฏิเสธแม้ข้ามฟอร์ม
  const bad = await page.request.post("/api/admin/music/upload-url", {
    data: { title: "x", licenseNote: " ", mime: "audio/mpeg", bytes: 100, originalName: "x.mp3", durationMs: 1000 },
  });
  expect(bad.status()).toBe(400);
  // ไฟล์เสียงยังอัปโหลดเป็นสื่อโฆษณาไม่ได้ (AD-122)
  const ad = await page.request.post("/api/admin/media/upload-url", { data: { kind: "audio", mime: "audio/mpeg", bytes: 100, originalName: "x.mp3", durationMs: 1000 } });
  expect(ad.status()).toBe(400);
});

test("เลือกโครงการ → แอปได้เพลงตามลำดับ · เลื่อนลำดับ · เอาออก", async ({ page }) => {
  await page.goto("/music");
  for (const t of [first, second]) {
    const box = row(page, t).getByRole("checkbox", { name: /\(CU\)$/ });
    await Promise.all([saved(page, "PUT"), box.check()]);
    await expect(box).toBeChecked();
  }
  const list = playlist(page, "CU").getByRole("listitem");
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`), new RegExp(`^2\\.${second}`)]);
  let app = await appMusic(page);
  expect(app.tracks.map((t) => t.title)).toEqual([first, second]);
  expect(app.tracks[0]).toMatchObject({ mime: "audio/mpeg", bytes: 417 * 200 });
  expect(app.tracks[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(app.tracks[0].duration_ms).toBeGreaterThan(4500);
  expect(app.tracks[0].duration_ms).toBeLessThan(6000);
  expect(app.tracks[0].media_url).toContain(`/api/station/projects/CU/music/${app.tracks[0].track_id}/file?v=${app.tracks[0].sha256.slice(0, 12)}`);
  const file = await page.request.get(app.tracks[0].media_url, { headers: { "x-api-key": appKey }, maxRedirects: 0 });
  expect(file.status()).toBe(302);
  // โครงการอื่นไม่ได้เพลงนี้
  expect((await appMusic(page, "KU")).tracks).toEqual([]);
  expect((await page.request.get(app.tracks[0].media_url.replace("/CU/", "/KU/"), { headers: { "x-api-key": appKey }, maxRedirects: 0 })).status()).toBe(404);

  await Promise.all([saved(page, "PUT"), playlist(page, "CU").getByRole("button", { name: `เลื่อน ${second} ขึ้น` }).click()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${second}`), new RegExp(`^2\\.${first}`)]);
  await expect(playlist(page, "CU").getByRole("button", { name: `เลื่อน ${second} ขึ้น` })).toBeDisabled();
  app = await appMusic(page);
  expect(app.tracks.map((t) => t.title)).toEqual([second, first]);

  // เอาออกจาก CU แล้วใส่กลับ = ต่อท้าย
  const box = row(page, second).getByRole("checkbox", { name: /\(CU\)$/ });
  await Promise.all([saved(page, "PUT"), box.uncheck()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`)]);
  await Promise.all([saved(page, "PUT"), box.check()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`), new RegExp(`^2\\.${second}`)]);
});

test("แก้ชื่อ/ที่มาของสิทธิ์ · ลบ → แอปไม่ได้เพลงนั้น · บันทึกการใช้งาน", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/music");
  const renamed = `${second} (แก้)`;
  await row(page, second).getByRole("button", { name: "แก้ไข" }).click();
  const form = tracks(page).getByTestId("music-track").filter({ has: page.getByRole("button", { name: "บันทึก" }) });
  await form.getByLabel("ชื่อเพลง").fill(renamed);
  await form.getByLabel("ที่มาของสิทธิ์เปิดในที่สาธารณะ").fill("ซื้อสิทธิ์จาก E2E Music #2");
  await Promise.all([saved(page, "PATCH"), form.getByRole("button", { name: "บันทึก" }).click()]);
  await expect(row(page, renamed).getByTestId("music-license")).toHaveText("สิทธิ์: ซื้อสิทธิ์จาก E2E Music #2");
  expect((await appMusic(page)).tracks.map((t) => t.title)).toEqual([first, renamed]);

  await Promise.all([saved(page, "DELETE"), row(page, renamed).getByRole("button", { name: "ลบ" }).click()]);
  await expect(row(page, renamed)).toHaveCount(0);
  expect((await appMusic(page)).tracks.map((t) => t.title)).toEqual([first]);

  await page.goto("/audit?entity=music_track");
  await expect(page.getByRole("row").filter({ hasText: renamed }).first()).toBeVisible();
});

test.describe("ผู้ดูแลโครงการ", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เข้าหน้าเพลง / API เพลงไม่ได้", async ({ page }) => {
    expect((await page.goto("/music"))?.status()).toBe(404);
    expect((await page.request.get("/api/admin/music")).status()).toBe(403);
  });
});
