import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Thai, Montserrat } from "next/font/google";
import "./globals.css";

// ฟอนต์ชุดเดียวกับ evt-office: Montserrat (อังกฤษ) + IBM Plex Sans Thai (ไทย)
const montserrat = Montserrat({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-montserrat" });
const ibmPlexThai = IBM_Plex_Sans_Thai({ subsets: ["thai", "latin"], weight: ["400", "500", "700"], variable: "--font-ibm-plex-thai" });

export const metadata: Metadata = {
  title: "EVT Ad Content",
  description: "ระบบบริหารโฆษณาและคอนเทนต์ — เสียงตามสายและจอป้ายอัจฉริยะ",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = { themeColor: "#00652E", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={`${montserrat.variable} ${ibmPlexThai.variable}`}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
