// หน้าแรกชั่วคราว — หน้าหลังบ้านจริงอยู่ในคิวงาน (docs/TASK-QUEUE.md)
const sections = [
  { title: "แคมเปญ", desc: "สร้างและตั้งเวลาโฆษณา / ประชาสัมพันธ์ของโครงการ" },
  { title: "คลังสื่อ", desc: "อัปโหลดวิดีโอ ภาพ เสียง (เก็บใน Cloudflare R2)" },
  { title: "โครงการ", desc: "หมวดที่ห้ามแสดง · การอนุมัติโฆษณา · สัดส่วนคอนเทนต์โครงการ" },
  { title: "อุปกรณ์", desc: "แอปเสียงตามสายและจอป้าย — สถานะ ออนไลน์ เวอร์ชัน playlist" },
  { title: "รายงาน", desc: "Proof-of-Play รายวัน ต่อแคมเปญ / โครงการ / อุปกรณ์" },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <h1 className="text-2xl font-semibold">EVT Ad Content</h1>
      <p className="mt-1 text-slate-600">ระบบบริหารโฆษณาและคอนเทนต์สำหรับโครงการเดินรถ</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map((s) => (
          <div key={s.title} className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="font-medium">{s.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{s.desc}</p>
            <p className="mt-3 text-xs text-slate-400">ยังไม่เปิดใช้</p>
          </div>
        ))}
      </div>
    </main>
  );
}
