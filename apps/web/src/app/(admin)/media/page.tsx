import { MEDIA_LIMITS, listMedia } from "@/server/routes/admin-media";
import { requireSection } from "../section";
import { MediaManager } from "./media-manager";

export default async function MediaPage() {
  const { user, item } = await requireSection("/media");
  const media = await listMedia(user);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p className="mt-1 text-slate-600">{item.desc}</p>
      {user.role === "project_admin" && <p className="mt-1 text-sm text-slate-500">แสดงเฉพาะสื่อที่คุณอัปโหลด</p>}
      <MediaManager media={media} limits={MEDIA_LIMITS} />
    </div>
  );
}
