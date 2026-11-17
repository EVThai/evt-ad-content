import { listAdvertisers } from "@/server/routes/admin-advertisers";
import { requireSection } from "../section";
import { AdvertisersManager } from "./advertisers-manager";

export default async function AdvertisersPage() {
  const { item } = await requireSection("/advertisers");
  const rows = await listAdvertisers();
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 text-sm text-gray-500">เก็บเฉพาะชื่อองค์กร — ห้ามใส่ชื่อผู้ติดต่อ เบอร์โทร หรืออีเมล (PDPA)</p>
      <AdvertisersManager advertisers={rows.map((r) => ({ id: r.id, name: r.name, active: r.active }))} />
    </div>
  );
}
