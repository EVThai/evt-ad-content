import { notFound } from "next/navigation";
import { bangkokYmd, campaignFormOptions } from "@/server/campaigns";
import { requireSection } from "../../section";
import { CampaignForm } from "../campaign-form";

export default async function NewCampaignPage() {
  const { user } = await requireSection("/campaigns");
  const options = await campaignFormOptions(user);
  if (!options.kinds.length) notFound();
  const kind = options.kinds[0];
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">สร้างแคมเปญ</h1>
      <p className="mt-0.5 text-sm text-gray-500">บันทึกเป็นร่าง — เพิ่มสื่อและพื้นที่แสดงได้หลังบันทึก</p>
      <CampaignForm
        options={options}
        initial={{
          name: "",
          kind,
          ownerProjectCode: kind === "project_pr" ? (options.projects[0]?.code ?? null) : null,
          advertiserId: null,
          categoryCode: null,
          startDate: bangkokYmd(new Date()),
          endDate: null,
          dailyStart: null,
          dailyEnd: null,
          daysOfWeek: 127,
          maxPlaysPerHour: null,
          geofenceRadiusM: null,
        }}
      />
    </div>
  );
}
