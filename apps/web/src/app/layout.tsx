import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EVT Ad Content",
  description: "ระบบบริหารโฆษณาและคอนเทนต์ — เสียงตามสายและจอป้ายอัจฉริยะ",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
