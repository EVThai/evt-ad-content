// วิเคราะห์แบตเตอรี่ (AD-170) — เมนูย่อยของอุปกรณ์ (AD-172) · สิทธิ์ตามเมนูอุปกรณ์ · project_admin เห็นเฉพาะเครื่องในโครงการตัวเอง
import { batteryAnalysis, batteryChecks, batteryFactors, batteryInsights } from "@/server/battery";
import { batteryDays } from "@/server/routes/admin-app-installs";
import { requireSection } from "../../section";
import { BatteryAnalysis } from "../battery-analysis";
import { BatteryChecks, BatteryFactors } from "./battery-deep";

export default async function BatteryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, item } = await requireSection("/devices/battery");
  const days = batteryDays((await searchParams).days);
  const [rows, checks, factors] = await Promise.all([batteryAnalysis(user, days), batteryChecks(user, days), batteryFactors(user, days)]);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc} · กดรูปแบตในหน้าเครื่องในรถเพื่อดูกราฟรายเครื่อง</p>
      <BatteryAnalysis days={days} rows={rows} insights={batteryInsights(rows)}>
        <BatteryChecks rows={checks} days={days} />
        <BatteryFactors rows={factors} />
      </BatteryAnalysis>
    </div>
  );
}
