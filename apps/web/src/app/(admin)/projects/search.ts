// ค้นหาโครงการจากชื่อหรือรหัส (AD-133) — ไม่สนตัวพิมพ์เล็ก/ใหญ่และช่องว่างหัวท้าย · ค่าว่าง = ทุกโครงการ
export const matchesProject = (p: { code: string; name: string }, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
};
