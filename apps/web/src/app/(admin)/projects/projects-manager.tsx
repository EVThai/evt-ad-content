"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ProjectSummary } from "@/server/projects";
import { ProjectAdmins } from "./project-admins";
import { matchesProject } from "./search";

type Category = { code: string; name: string };
type Draft = { requireAdApproval: boolean; prSharePercent: number; blockedCategories: string[] };

const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

export function ProjectsManager({ projects, categories, canManageAdmins }: { projects: ProjectSummary[]; categories: Category[]; canManageAdmins: boolean }) {
  const [query, setQuery] = useState("");
  if (projects.length === 0)
    return (
      <p className="mt-6 rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
        ยังไม่มีโครงการ — กด &quot;ดึงข้อมูลโครงการ&quot; ด้านบน (ผู้ดูแลระบบ) หรือบัญชีนี้ยังไม่ได้ผูกกับโครงการ
      </p>
    );
  const catName = new Map(categories.map((c) => [c.code, c.name]));
  const shown = projects.filter((p) => matchesProject(p, query));
  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="ค้นหาโครงการ"
          placeholder="ค้นหาจากชื่อหรือรหัสโครงการ เช่น จุฬา หรือ CU"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full max-w-md rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
        />
        {query.trim() && (
          <span className="text-sm text-gray-500">
            พบ {shown.length} จาก {projects.length} โครงการ
          </span>
        )}
      </div>
      {shown.length === 0 && <p className="text-sm text-gray-500">ไม่พบโครงการที่ตรงกับ &quot;{query.trim()}&quot;</p>}
      {shown.map((p) => (
        <ProjectCard key={p.code} project={p} categories={categories} catName={catName} canManageAdmins={canManageAdmins} />
      ))}
    </div>
  );
}

function ProjectCard({
  project: p,
  categories,
  catName,
  canManageAdmins,
}: {
  project: ProjectSummary;
  categories: Category[];
  catName: Map<string, string>;
  canManageAdmins: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${encodeURIComponent(p.code)}/settings`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        setDraft(null);
        router.refresh();
      } else {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? "บันทึกไม่สำเร็จ");
      }
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  return (
    <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">
            {p.name} <span className="text-sm font-normal text-gray-400">({p.code})</span>
          </h2>
          {!p.active && <p className="text-sm text-amber-700">ไม่พบในระบบ fleet รอบ sync ล่าสุด</p>}
          <p className="mt-1 text-sm text-gray-500">
            {p.routes} สาย · {p.stops} ป้าย · {p.devices} อุปกรณ์
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <Link href={`/projects/${encodeURIComponent(p.code)}/preview`} className={btn}>
          ดูตัวอย่างจอในรถ
        </Link>
        {!draft && (
          <button
            type="button"
            className={btn}
            onClick={() =>
              setDraft({ requireAdApproval: p.requireAdApproval, prSharePercent: p.prSharePercent, blockedCategories: p.blockedCategories })
            }
          >
            แก้ไขการตั้งค่า
          </button>
        )}
        </div>
      </div>

      {draft ? (
        <form onSubmit={save} className="mt-4 space-y-4 border-t border-gray-100 pt-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.requireAdApproval}
              onChange={(e) => setDraft({ ...draft, requireAdApproval: e.target.checked })}
            />
            โฆษณาเชิงพาณิชย์ต้องให้โครงการกดอนุมัติก่อนขึ้น
          </label>
          <label className="block text-sm">
            <span className="font-medium">สัดส่วนเวลาที่กันไว้ให้คอนเทนต์ของโครงการ</span>
            <span className="mt-1 flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                required
                value={draft.prSharePercent}
                onChange={(e) => setDraft({ ...draft, prSharePercent: Number(e.target.value) })}
                className="w-24 rounded-xl border border-gray-300 px-3 py-2"
              />
              %
            </span>
          </label>
          <fieldset>
            <legend className="text-sm font-medium">หมวดโฆษณาที่ห้ามแสดงในโครงการนี้</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((c) => (
                <label key={c.code} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.blockedCategories.includes(c.code)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        blockedCategories: e.target.checked
                          ? [...draft.blockedCategories, c.code]
                          : draft.blockedCategories.filter((x) => x !== c.code),
                      })
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
              {busy ? "กำลังบันทึก…" : "บันทึก"}
            </button>
            <button type="button" className={btn} onClick={() => setDraft(null)}>
              ยกเลิก
            </button>
          </div>
        </form>
      ) : (
        <dl className="mt-4 grid gap-3 border-t border-gray-100 pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-gray-500">ต้องอนุมัติโฆษณา</dt>
            <dd>{p.requireAdApproval ? "เปิด" : "ปิด"}</dd>
          </div>
          <div>
            <dt className="text-gray-500">สัดส่วนคอนเทนต์โครงการ</dt>
            <dd>{p.prSharePercent}%</dd>
          </div>
          <div>
            <dt className="text-gray-500">หมวดที่ห้าม</dt>
            <dd>{p.blockedCategories.map((c) => catName.get(c) ?? c).join(", ") || "ไม่มี"}</dd>
          </div>
        </dl>
      )}
      <ProjectAdmins code={p.code} admins={p.admins} canManage={canManageAdmins} />
    </section>
  );
}
