#!/usr/bin/env node
// Hook (PreToolUse: Bash|PowerShell) — กติกาโปรเจกต์: ต้องผ่าน Playwright E2E ก่อนเปิด PR เข้า main ทุกครั้ง
// ทำงานเฉพาะคำสั่ง `gh pr create` ที่ปลายทางเป็น main (--base/-B main หรือไม่ระบุ = ค่าเริ่มต้นของรีโปคือ main)
// ผ่าน → exit 0 (ให้คำสั่งทำงานต่อ) · ไม่ผ่าน/รันไม่ได้ → exit 2 + เหตุผลทาง stderr (Claude Code บล็อกคำสั่ง)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const input = (() => {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
})();
const command = String(input?.tool_input?.command ?? "");

// ไม่ใช่การเปิด PR → ไม่ยุ่ง · นับเฉพาะ `gh pr create` ที่เป็นคำสั่งจริง (ต้นคำสั่ง/หลัง ; && || | ( ขึ้นบรรทัด)
// ไม่นับข้อความในเครื่องหมายคำพูดหรือ heredoc (เช่น เอกสารที่พูดถึงคำสั่งนี้)
const bare = command
  .replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, "")
  .replace(/'[^']*'/g, "''")
  .replace(/"(?:\\.|[^"\\])*"/g, '""');
if (!/(?:^|[;&|(\n])\s*gh\s+pr\s+create\b/.test(bare)) process.exit(0);
const base = /(?:--base[=\s]+|-B\s+)["']?([^\s"']+)/.exec(command)?.[1];
if (base && base !== "main") process.exit(0);
// ตรวจเฉพาะการจับคำสั่ง (ใช้ทดสอบ hook): E2E_HOOK_DRY_RUN=1 → บอกว่าจะรัน แล้วจบ
if (process.env.E2E_HOOK_DRY_RUN === "1") {
  process.stdout.write("WOULD_RUN\n");
  process.exit(0);
}

const block = (msg) => {
  process.stderr.write(`[ต้องผ่าน Playwright ก่อนเปิด PR เข้า main] ${msg}\n`);
  process.exit(2);
};

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const env = { ...process.env };
delete env.CI; // ไม่ให้ retry ซ่อนผลที่กระโดด
// Claude Code ที่เปิดก่อนตั้งตัวแปรถาวรของ Windows จะไม่เห็นค่า — อ่านจาก registry ของผู้ใช้แทน
if (!env.E2E_DATABASE_URL?.trim() && process.platform === "win32") {
  const reg = spawnSync("reg", ["query", "HKCU\\Environment", "/v", "E2E_DATABASE_URL"], { encoding: "utf8" });
  const m = /E2E_DATABASE_URL\s+REG_\w+\s+(\S+)/.exec(reg.stdout ?? "");
  if (m) env.E2E_DATABASE_URL = m[1];
}
if (!env.E2E_DATABASE_URL?.trim())
  block("ไม่ได้ตั้ง E2E_DATABASE_URL — ตั้งเป็น postgresql://...@127.0.0.1:5432/evt_ad_content_e2e แล้วรัน pnpm --filter @evt/ad-web e2e เอง");

// เซิร์ฟเวอร์ E2E ค้างจากรอบที่ถูกปิดกลางทางจะตอบ 500 ทุกหน้า และ Playwright จะใช้ตัวนั้นซ้ำ — เช็กก่อน
try {
  const res = await fetch("http://localhost:3011/api/health", { signal: AbortSignal.timeout(5000) });
  if (res.status !== 200) block("มีเซิร์ฟเวอร์ค้างที่พอร์ต 3011 แต่ตอบไม่ปกติ — ปิด process ที่ใช้พอร์ต 3011 ก่อนแล้วลองใหม่");
} catch {
  // ไม่มีใครใช้ 3011 = ปกติ Playwright จะเปิดเอง
}

process.stderr.write("กำลังรัน Playwright E2E ก่อนเปิด PR เข้า main…\n");
const run = spawnSync("pnpm", ["--filter", "@evt/ad-web", "e2e", "--reporter=line"], { cwd: repo, env, encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
const out = `${run.stdout ?? ""}${run.stderr ?? ""}`;
const summary = out
  .split(/\r?\n/)
  .filter((l) => /^\s+\d+\) \[|\b(passed|failed|flaky|did not run)\b/.test(l))
  .slice(-15)
  .join("\n");
if (run.status !== 0) block(`E2E ไม่ผ่าน — แก้ก่อนเปิด PR (รายงาน: apps/web/e2e/.report)\n${summary || out.slice(-2000)}`);

process.stdout.write(JSON.stringify({ systemMessage: `Playwright E2E ผ่านก่อนเปิด PR: ${summary.trim().split("\n").pop()?.trim() ?? "ok"}` }));
process.exit(0);
