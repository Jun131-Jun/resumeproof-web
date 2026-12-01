"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import ModelStatusButton from "@/components/ModelStatusButton";

const NAV_ITEMS = [
  { href: "/", label: "简历分析", match: (pathname: string) => pathname === "/" || pathname === "/result" },
  { href: "/dashboard", label: "求职看板", match: (pathname: string) => pathname.startsWith("/dashboard") },
  { href: "/plaza", label: "面经广场", match: (pathname: string) => pathname.startsWith("/plaza") },
  { href: "/question-bank", label: "我的题库", match: (pathname: string) => pathname.startsWith("/question-bank") },
];

export default function SiteNav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-[11px] font-bold text-white">
            RP
          </span>
          <span className="text-[15px] font-bold tracking-tight text-slate-900">
            ResumeProof
          </span>
        </Link>

        <nav className="hidden h-full items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex h-full items-center border-b-2 px-3 text-sm transition-colors ${
                  active
                    ? "border-slate-900 font-semibold text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <ModelStatusButton />
        </div>
      </div>

      <nav className="flex items-center gap-1 overflow-x-auto border-t border-slate-200/70 px-4 py-2 md:hidden">
        {NAV_ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? "bg-slate-900 text-white"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
