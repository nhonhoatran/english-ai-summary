import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { CatWidget } from "@/components/cat/cat-widget";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = process.env.ENGLISH_SUMMARY_DESKTOP === "1" ? {
  title: {
    default: "English AI Summary",
    template: "%s · English AI Summary",
  },
  description:
    "Ứng dụng học tiếng Anh và tiếng Trung qua video YouTube, luyện viết, hội thoại và ôn flashcard với kho dữ liệu riêng.",
  applicationName: "English AI Summary",
} : {
  // `template` lets a page set its own tab title while keeping the app name.
  title: {
    default: "Lớp Học Online — Học Tiếng Anh & Trung qua video YouTube",
    template: "%s · Lớp Học Online",
  },
  description:
    "Tạo lớp học trực tuyến từ bất kỳ video YouTube nào: thoại, từ vựng, ngữ pháp, quiz và luyện viết đồng bộ real-time cho cả lớp.",
  applicationName: "Lớp Học Online",
  openGraph: {
    title: "Lớp Học Online — Học Tiếng Anh & Trung qua video YouTube",
    description:
      "Tạo lớp học trực tuyến từ bất kỳ video YouTube nào, học cùng bạn bè real-time.",
    type: "website",
    locale: "vi_VN",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased selection:bg-emerald-500/20 selection:text-emerald-300`}
    >
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100 font-sans">
        {children}
        <CatWidget />
      </body>
    </html>
  );
}

