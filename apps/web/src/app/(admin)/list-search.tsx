"use client";

// ช่องค้นหารายการในหน้า (AD-133, AD-140) — กรองทันทีตามที่พิมพ์ · ไม่สนตัวพิมพ์เล็ก/ใหญ่และช่องว่างหัวท้าย
export const matchesQuery = (query: string, ...fields: (string | null | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || fields.some((f) => f?.toLowerCase().includes(q));
};

export function ListSearch({
  value,
  onChange,
  placeholder,
  shown,
  total,
  unit,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  shown: number;
  total: number;
  /** หน่วยในข้อความ "พบ N จาก M …" */
  unit: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full max-w-md rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
      />
      {value.trim() && (
        <span className="text-sm text-gray-500">
          พบ {shown} จาก {total} {unit}
        </span>
      )}
    </div>
  );
}
