import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import PageTransition from "@/components/PageTransition";
import SiteNav from "@/components/SiteNav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ResumeProof · 简历匹配分析",
  description:
    "粘贴简历与目标岗位 JD，快速获得匹配度评分、命中要点与可执行的修改建议。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} h-full overflow-x-hidden antialiased`}
    >
      <body className="flex min-h-full flex-col overflow-x-hidden bg-slate-50 text-slate-900">
        <SiteNav />
        <PageTransition>{children}</PageTransition>
        <Toaster
          position="top-center"
          richColors
          closeButton
          toastOptions={{ className: "rounded-xl" }}
        />
      </body>
    </html>
  );
}
