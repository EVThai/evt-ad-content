// เพลงพื้นหลัง (AD-177) — ผู้ดูแลระบบเท่านั้น (ตาม NAV)
import { listProjects } from "@/server/projects";
import { listMusicTracks } from "@/server/music";
import { requireSection } from "../section";
import { MusicManager } from "./music-manager";

export default async function MusicPage() {
  const { user, item } = await requireSection("/music");
  const [tracks, projects] = await Promise.all([listMusicTracks(), listProjects(user)]);
  // โครงการที่ปิดไปแล้วแต่ยังมีเพลงอยู่ ให้เห็นเพื่อเอาออกได้
  const used = new Set(tracks.flatMap((t) => t.projects.map((p) => p.code)));
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <MusicManager tracks={tracks} projects={projects.filter((p) => p.active || used.has(p.code)).map((p) => ({ code: p.code, name: p.name }))} />
    </div>
  );
}
