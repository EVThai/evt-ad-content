// ตั้งค่าการเล่นเพลงต่อโครงการ (AD-178) — ใช้ร่วม API และหน้าเว็บ
// สัญญากับแอป: `playback` ใน GET /api/station/projects/:code/music (ดู HANDOFF ตาราง API)

/** ช่วงเวลาเล่น — เวลาไทย "HH:MM" 24 ชม. · เริ่มนับรวม สิ้นสุดไม่นับ · end < start = ข้ามเที่ยงคืน */
export type MusicHourWindow = { start: string; end: string };

export type MusicPlaybackRules = {
  /** ระดับเสียงเริ่มต้น 0–100 % */
  defaultVolumePct: number;
  /** [] = ทั้งวัน */
  hours: MusicHourWindow[];
  /** null ทั้งคู่ = เล่นต่อเนื่อง */
  tracksPerSet: number | null;
  restMinutes: number | null;
};

export const MUSIC_PLAYBACK_LIMITS = {
  maxWindows: 4,
  tracksPerSet: { min: 1, max: 50 },
  restMinutes: { min: 1, max: 240 },
} as const;

/** ค่าเมื่อโครงการยังไม่มีแถวตั้งค่า */
export const MUSIC_PLAYBACK_DEFAULTS = {
  enabled: true,
  allDevices: true,
  defaultVolumePct: 50,
  volumeSetAt: null as string | null,
  hours: [] as MusicHourWindow[],
  tracksPerSet: null as number | null,
  restMinutes: null as number | null,
};

export const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** ข้อความภาษาไทยของทุกข้อที่ไม่ผ่าน · [] = ผ่าน */
export function musicPlaybackProblems(r: MusicPlaybackRules): string[] {
  const out: string[] = [];
  if (!isInt(r.defaultVolumePct) || r.defaultVolumePct < 0 || r.defaultVolumePct > 100) out.push("ระดับเสียงต้องเป็นจำนวนเต็ม 0–100 %");
  if (!Array.isArray(r.hours) || r.hours.length > MUSIC_PLAYBACK_LIMITS.maxWindows) out.push(`ช่วงเวลาเล่นได้ไม่เกิน ${MUSIC_PLAYBACK_LIMITS.maxWindows} ช่วง`);
  else
    r.hours.forEach((w, i) => {
      const n = r.hours.length > 1 ? ` ช่วงที่ ${i + 1}` : "";
      if (!HH_MM.test(w?.start ?? "") || !HH_MM.test(w?.end ?? "")) out.push(`เวลา${n} ต้องเป็น HH:MM (00:00–23:59)`);
      else if (w.start === w.end) out.push(`เวลาเริ่มและเวลาสิ้นสุด${n} ต้องไม่เท่ากัน`);
    });
  const { tracksPerSet: t, restMinutes: m } = r;
  if ((t === null) !== (m === null)) out.push("กำหนดจำนวนเพลงและเวลาพักให้ครบทั้งคู่ หรือเลือกเล่นต่อเนื่อง");
  else if (t !== null && m !== null) {
    const L = MUSIC_PLAYBACK_LIMITS;
    if (!isInt(t) || t < L.tracksPerSet.min || t > L.tracksPerSet.max) out.push(`จำนวนเพลงต่อรอบต้องเป็น ${L.tracksPerSet.min}–${L.tracksPerSet.max}`);
    if (!isInt(m) || m < L.restMinutes.min || m > L.restMinutes.max) out.push(`เวลาพักต้องเป็น ${L.restMinutes.min}–${L.restMinutes.max} นาที`);
  }
  return out;
}
