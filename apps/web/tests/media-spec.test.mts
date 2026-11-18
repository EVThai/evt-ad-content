// สเปกไฟล์สื่อ D-5 (AD-104) — mediaSpecProblems ใช้ทั้งใน browser และ API
import assert from "node:assert/strict";
import { test } from "node:test";
import { mediaSpecProblems } from "../../../packages/shared/src/media-spec";

const ok = (kind: "video" | "image" | "audio", durationMs: number | null, width: number | null, height: number | null) =>
  assert.deepEqual(mediaSpecProblems(kind, { durationMs, width, height }), [], `${kind} ${durationMs} ${width}×${height}`);
const bad = (kind: "video" | "image" | "audio", durationMs: number | null, width: number | null, height: number | null, re: RegExp) => {
  const p = mediaSpecProblems(kind, { durationMs, width, height });
  assert.equal(p.length, 1, `${kind} ${durationMs} ${width}×${height}: ${p.join(" | ")}`);
  assert.match(p[0], re);
};

test("ผ่าน: 30 s พอดี, 1920×1080, 1280×720, 1920×1088 (คลาดเล็กน้อย)", () => {
  ok("video", 30_000, 1920, 1080);
  ok("video", 15_000, 1280, 720);
  ok("video", 10_000, 1920, 1088);
  ok("image", 10_000, 1920, 1080);
  ok("audio", 29_999, null, null);
});

test("ยาวเกิน 30 s", () => {
  bad("video", 30_001, 1920, 1080, /ยาวเกิน 30 วินาที/);
  bad("audio", 45_000, null, null, /45\.0 วินาที/);
});

test("แนวตั้ง 9:16 สำหรับช่องโฆษณาในแอปจอในรถ (AD-125): 1080×1920, 720×1280", () => {
  ok("video", 10_000, 1080, 1920);
  ok("image", 10_000, 720, 1280);
  bad("image", 10_000, 2160, 3840, /เกิน/);
  bad("video", 10_000, 480, 854, /ต่ำเกินไป/);
});

test("ไม่ใช่ 16:9 / ใหญ่เกิน / เล็กเกิน", () => {
  bad("image", 10_000, 1600, 1200, /16:9 หรือแนวตั้ง 9:16/);
  bad("image", 10_000, 1200, 1600, /16:9 หรือแนวตั้ง 9:16/);
  bad("image", 10_000, 3840, 2160, /เกิน 1920×1080/);
  bad("video", 10_000, 854, 480, /ต่ำเกินไป/);
});

test("อ่าน metadata ไม่ได้ → ไม่ผ่าน (บอกให้ใช้ H.264)", () => {
  bad("video", 10_000, null, null, /H\.264/);
  bad("audio", null, null, null, /ความยาว/);
  assert.equal(mediaSpecProblems("video", { durationMs: null, width: null, height: null }).length, 2);
});

test("ภาพ: ต้องกำหนดเวลาแสดง 1–30 วินาที (AD-123)", () => {
  ok("image", 1_000, 1920, 1080);
  ok("image", 30_000, 1920, 1080);
  bad("image", null, 1920, 1080, /เวลาแสดงภาพ/);
  bad("image", 500, 1920, 1080, /1–30 วินาที/);
  bad("image", 31_000, 1920, 1080, /1–30 วินาที/);
});
