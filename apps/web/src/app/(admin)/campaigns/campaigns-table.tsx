"use client";

// รายการแคมเปญ + ค้นหา (AD-140) — ชื่อ ผู้ลงโฆษณา โครงการ ประเภท สถานะ
import Link from "next/link";
import { useState } from "react";
import type { CampaignListItem } from "@/server/campaigns";
import { ListSearch, matchesQuery } from "../list-search";
import { KIND_LABELS, STATUS_LABELS, STATUS_STYLES } from "./labels";

export function CampaignsTable({ campaigns }: { campaigns: CampaignListItem[] }) {
  const [query, setQuery] = useState("");
  const shown = campaigns.filter((c) =>
    matchesQuery(query, c.name, c.advertiserName, c.ownerProjectCode, KIND_LABELS[c.kind], STATUS_LABELS[c.status], c.categoryCode),
  );
  return (
    <div className="mt-6 space-y-4">
      <ListSearch
        value={query}
        onChange={setQuery}
        placeholder="ค้นหาแคมเปญ ผู้ลงโฆษณา โครงการ หรือสถานะ"
        shown={shown.length}
        total={campaigns.length}
        unit="แคมเปญ"
      />
      {shown.length === 0 ? (
        <p className="text-sm text-gray-500">ไม่พบแคมเปญที่ตรงกับ &quot;{query.trim()}&quot;</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">แคมเปญ</th>
                <th className="px-4 py-2 font-medium">ประเภท</th>
                <th className="px-4 py-2 font-medium">ช่วงวันที่</th>
                <th className="px-4 py-2 font-medium">สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} className="border-b border-gray-100 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/campaigns/${c.id}`} className="font-medium underline-offset-2 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-gray-500">{c.advertiserName ?? c.ownerProjectCode ?? ""}</div>
                  </td>
                  <td className="px-4 py-3">{KIND_LABELS[c.kind]}</td>
                  <td className="px-4 py-3">
                    {c.startDate} – {c.endDate ?? "ไม่กำหนด"}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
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
