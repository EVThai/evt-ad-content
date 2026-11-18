// กรอบหน้า login / เปลี่ยนรหัสผ่าน — แบบเดียวกับหน้า login ของ evt-office (พื้นไล่สีเขียว + การ์ดขาวมีโลโก้)
import Image from "next/image";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-deep via-brand to-brand-light px-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="h-1.5 bg-gradient-to-r from-brand-light via-brand to-brand-deep" />
        <div className="px-8 py-10">
          <div className="mb-8 flex flex-col items-center gap-3">
            <Image src="/Logo.png" alt="EVT" width={72} height={72} className="object-contain" priority />
            <div className="text-center">
              <h1 className="text-xl font-bold text-gray-900">{title}</h1>
              {subtitle && <div className="mt-0.5 text-sm text-gray-500">{subtitle}</div>}
            </div>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}

/** ช่องกรอกแบบ evt-office */
export const authInput =
  "w-full rounded-xl border border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-900 placeholder-gray-400 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand";
export const authButton = "w-full rounded-xl bg-brand py-3 font-semibold text-white transition hover:bg-brand-dark disabled:bg-brand/60";
