// ดูตัวอย่าง manifest ของอุปกรณ์ (AD-112) — สิ่งที่เครื่องจะได้ถ้าดึงตอนนี้ (หรือ ณ วันที่เลือก) ตามกฎใน server/manifest.ts
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDevice, previewManifest } from "@/server/routes/admin-devices";
import { requireSection } from "../../../section";
import { CHANNEL_LABELS, DAY_LABELS, KIND_LABELS } from "../../../campaigns/labels";

const days = (mask: number) => (mask === 127 ? "ทุกวัน" : DAY_LABELS.filter((_, i) => mask & (1 << i)).join(" "));

export default async function ManifestPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ at?: string }>;
}) {
  const { user } = await requireSection("/devices");
  const d = await getDevice(user, (await params).id);
  if (!d) notFound();
  const at = (await searchParams).at;
  const valid = at && /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : undefined;
  const { manifest, etag, campaignNames } = await previewManifest(d, valid);

  return (
    <div>
      <Link href="/devices" className="text-sm text-brand hover:underline">
        ← อุปกรณ์ทั้งหมด
      </Link>
      <h1 className="mt-2 text-xl font-bold text-gray-900">Manifest ของ {d.code}</h1>
      <p className="mt-1 text-sm text-gray-500">
        สิ่งที่เครื่องจะได้{valid ? ` ณ 12:00 วันที่ ${valid}` : " ถ้าดึงตอนนี้"} · ETag {etag}
      </p>
      <form className="mt-4 flex flex-wrap items-end gap-2 text-sm">
        <label>
          <span className="block font-medium">ดู ณ วันที่</span>
          <input type="date" name="at" defaultValue={valid} className="mt-1 rounded-xl border border-gray-300 px-3 py-2" />
        </label>
        <button type="submit" className="rounded-xl border border-gray-300 px-3 py-2 hover:bg-gray-50">
          ดู
        </button>
        {valid && (
          <Link href={`/devices/${d.id}/manifest`} className="px-2 py-2 underline">
            ตอนนี้
          </Link>
        )}
      </form>

      {manifest.items.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
          ไม่มีคอนเทนต์ — ตรวจว่าแคมเปญอนุมัติแล้ว อยู่ในช่วงวันที่ ลงพื้นที่ที่ครอบคลุมเครื่องนี้ มีสื่อตรงช่องทาง และ (ถ้าเป็นโฆษณา) โครงการอนุมัติแล้ว
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">ลำดับ</th>
                <th className="px-4 py-2 font-medium">แคมเปญ</th>
                <th className="px-4 py-2 font-medium">ช่องทาง / สื่อ</th>
                <th className="px-4 py-2 font-medium">ช่วงเวลา</th>
                <th className="px-4 py-2 font-medium">เงื่อนไข</th>
              </tr>
            </thead>
            <tbody>
              {manifest.items.map((i) => (
                <tr key={i.creativeId} className="border-b border-gray-100 align-top last:border-0">
                  <td className="px-4 py-3">{i.priority}</td>
                  <td className="px-4 py-3">
                    <Link href={`/campaigns/${i.campaignId}`} className="font-medium underline-offset-2 hover:underline">
                      {campaignNames[i.campaignId] ?? i.campaignId}
                    </Link>
                    <div className="text-gray-500">{KIND_LABELS[i.campaignKind]}</div>
                  </td>
                  <td className="px-4 py-3">
                    {CHANNEL_LABELS[i.channel]}
                    <div className="text-gray-500">
                      {i.media ? `${i.media.kind}${i.media.durationMs != null ? ` · ${(i.media.durationMs / 1000).toFixed(1)} s` : ""}` : ""}
                      {i.text ? ` “${i.text}”` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {i.window.dailyStart ? `${i.window.dailyStart}–${i.window.dailyEnd}` : "ทั้งวัน"}
                    <div className="text-gray-500">{days(i.window.daysOfWeek)}</div>
                  </td>
                  <td className="px-4 py-3">
                    {i.maxPlaysPerHour ? `≤ ${i.maxPlaysPerHour} ครั้ง/ชม.` : "ไม่จำกัดรอบ"}
                    {i.geofence && <div className="text-gray-500">ใกล้ป้าย {i.geofence.stopIds.join(", ")} ในรัศมี {i.geofence.radiusM} m</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
