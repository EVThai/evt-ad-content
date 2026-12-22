// หน้าผู้ลงโฆษณา + คลังสื่อของรายนั้น (AD-124)
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdvertiser } from "@/server/advertisers";
import { MEDIA_LIMITS, listMedia } from "@/server/routes/admin-media";
import { requireSection } from "../../section";
import { AuditHistory } from "../../audit/audit-history";
import { MediaManager } from "./media-manager";

export default async function AdvertiserPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSection("/advertisers");
  const a = await getAdvertiser(user, (await params).id);
  if (!a) notFound();
  const media = await listMedia(user, a.id);
  return (
    <div>
      <Link href="/advertisers" className="text-sm text-brand hover:underline">
        ← ผู้ลงโฆษณาทั้งหมด
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-gray-900">{a.name}</h1>
        {a.projectCode && <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-brand">โครงการ {a.projectCode}</span>}
        {a.isEvt && <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-brand">ประกาศระบบ</span>}
        {!a.active && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">ปิดใช้</span>}
      </div>
      <p className="mt-0.5 text-sm text-gray-500">
        คลังสื่อของ{a.projectCode ? "โครงการ — ใช้กับคอนเทนต์โครงการ" : a.isEvt ? " EVT — ใช้กับประกาศระบบ" : "ผู้ลงโฆษณา — ใช้กับแคมเปญโฆษณาของรายนี้"}
      </p>
      {a.active ? (
        <MediaManager advertiserId={a.id} media={media} limits={MEDIA_LIMITS} canMusic={user.role === "super_admin"} />
      ) : (
        <p className="mt-6 text-sm text-gray-500">ผู้ลงโฆษณานี้ถูกปิดใช้ — อัปโหลดสื่อใหม่ไม่ได้</p>
      )}
      <AuditHistory user={user} entity="advertiser" entityId={a.id} />
    </div>
  );
}
