import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-cairo",
});

export const metadata: Metadata = {
  title: "مذاكِر — مساعد الثانوي والبكالوريا",
  description: "مساعد دراسي ذكي لطلبة الثانوي العام والبكالوريا: اسأل أي سؤال علمي، أو ارفع مذكرتك وخلّيه يشرحلك ويمتحنك ويعملك جدول مذاكرة.",
};

export const viewport: Viewport = {
  themeColor: "#f6f7fb",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable}>
      <body>{children}</body>
    </html>
  );
}
