// เพลงพื้นหลัง (AD-177) + ตั้งค่าการเล่นต่อโครงการ (AD-178) — ผู้ดูแลระบบเท่านั้น (ตาม NAV)
import { getDb } from "@evt/ad-db";
import { listProjects } from "@/server/projects";
import { getMusicSettings, listMusicDevices, listMusicTracks } from "@/server/music";
import { requireSection } from "../section";
import { MusicManager } from "./music-manager";
import { MusicSettingsSection } from "./music-settings";

export default async function MusicPage() {
  const { user, item } = await requireSection("/music");
  const [tracks, projects] = await Promise.all([listMusicTracks(), listProjects(user)]);
  // โครงการที่ปิดไปแล้วแต่ยังมีเพลงอยู่ ให้เห็นเพื่อเอาออกได้
  const used = new Set(tracks.flatMap((t) => t.projects.map((p) => p.code)));
  const shown = projects.filter((p) => p.active || used.has(p.code)).map((p) => ({ code: p.code, name: p.name }));
  // ตั้งค่าทุกโครงการ (รวมที่ยังไม่มีเพลง) — ตั้งไว้ก่อนเพิ่มเพลงได้
  const db = getDb();
  const settings = await getMusicSettings(
    db,
    shown.map((p) => p.code),
  );
  const withSettings = await Promise.all(
    shown.map(async (p) => {
      const m = settings.get(p.code)!;
      return {
        ...p,
        trackCount: tracks.filter((t) => t.ready && t.projects.some((x) => x.code === p.code)).length,
        settings: m,
        devices: await listMusicDevices(db, p.code, m.installIds),
      };
    }),
  );
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <MusicManager tracks={tracks} projects={shown} />
      <MusicSettingsSection projects={withSettings} />
    </div>
  );
}
