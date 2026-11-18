// ตัวอย่างจอในรถของโครงการ (AD-129) — รายการเดียวกับที่แอป StationAnnouncer ได้จาก API (ลำดับ เวลา ช่วงวันที่)
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@evt/ad-db";
import { canAccessProject } from "@/server/auth";
import { bangkokYmd } from "@/server/campaigns";
import { buildStationAds } from "@/server/manifest";
import { listProjects } from "@/server/projects";
import { requireSection } from "../../../section";
import { PreviewPlayer } from "./preview-player";

export default async function ProjectPreviewPage({ params }: { params: Promise<{ code: string }> }) {
  const { user } = await requireSection("/projects");
  const code = decodeURIComponent((await params).code);
  if (!canAccessProject(user, code)) notFound();
  const [project] = await listProjects({ ...user, projectCodes: [code] });
  if (!project) notFound();
  const ads = await buildStationAds(getDb(), code);
  const base = `/api/admin/projects/${encodeURIComponent(code)}/preview-media`;
  return (
    <div>
      <Link href="/projects" className="text-sm text-brand hover:underline">
        ← โครงการทั้งหมด
      </Link>
      <h1 className="mt-2 text-xl font-bold text-gray-900">
        ตัวอย่างจอในรถ · {project.name} <span className="text-base font-normal text-gray-400">({code})</span>
      </h1>
      <p className="mt-0.5 text-sm text-gray-500">
        กรอบด้านล่างคือช่องโฆษณาบนจอทีวีในรถ (กว้าง ≈2.5:1 ใต้แถบหัวจอ) แสดงเต็มภาพไม่ตัด · เล่นวนตามลำดับและเวลาเดียวกับที่แอปได้รับ · เลือกวันที่เพื่อดูว่าวันนั้นจะขึ้นอะไร ·
        บนรถจริงมีป้ายสถานีและประกาศในตัวของแอป (จับราว/ที่นั่ง/สัมภาระ) สลับด้วย และคนขับปิด เลื่อนลำดับ หรือลบบางรายการในเครื่องได้
      </p>
      <PreviewPlayer
        today={bangkokYmd(new Date())}
        ads={ads.map((a) => ({
          id: a.adId,
          title: a.title,
          kind: a.mediaType,
          src: `${base}/${a.mediaId}`,
          seconds: a.durationSeconds,
          startDate: a.startDate,
          endDate: a.endDate,
        }))}
      />
    </div>
  );
}
