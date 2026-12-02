"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import ModelStatusButton from "@/components/ModelStatusButton";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  {
    href: "/",
    label: "简历分析",
    match: (pathname: string) => pathname === "/" || pathname === "/result",
  },
  {
    href: "/workspace",
    label: "我的工作区",
    match: (pathname: string) => pathname.startsWith("/workspace"),
  },
  {
    href: "/resume-builder",
    label: "简历拼装",
    match: (pathname: string) => pathname.startsWith("/resume-builder"),
  },
  {
    href: "/dashboard",
    label: "求职看板",
    match: (pathname: string) => pathname.startsWith("/dashboard"),
  },
  {
    href: "/review",
    label: "面试复盘",
    match: (pathname: string) => pathname.startsWith("/review"),
  },
  {
    href: "/plaza",
    label: "面经广场",
    match: (pathname: string) => pathname.startsWith("/plaza"),
  },
  {
    href: "/question-bank",
    label: "我的题库",
    match: (pathname: string) => pathname.startsWith("/question-bank"),
  },
];

export default function SiteNav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [mobileOpen]);

  return (
    <header className="sticky top-3 z-50 px-3 sm:px-4">
      <motion.div
        initial={{ y: -16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 rounded-full border border-white/70 bg-white/70 px-2.5 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.25)] backdrop-blur-xl"
      >
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-full px-2 py-1"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
            RP
          </span>
          <span className="hidden text-[15px] font-bold tracking-tight text-slate-900 sm:inline">
            ResumeProof
          </span>
        </Link>

        <NavigationMenu className="hidden lg:flex">
          <NavigationMenuList>
            {NAV_ITEMS.map((item) => {
              const active = item.match(pathname);
              return (
                <NavigationMenuItem key={item.href}>
                  <NavigationMenuLink asChild active={active}>
                    <Link
                      href={item.href}
                      className={cn(
                        "inline-flex h-9 items-center rounded-full px-4 text-sm font-medium transition-colors",
                        active
                          ? "bg-slate-900 text-white shadow-sm hover:bg-slate-900 hover:text-white"
                          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900",
                      )}
                    >
                      {item.label}
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
              );
            })}
          </NavigationMenuList>
        </NavigationMenu>

        <div className="flex shrink-0 items-center gap-1.5">
          <ModelStatusButton />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="打开菜单"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white/80 text-slate-600 transition hover:bg-slate-100 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </motion.div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            className="fixed inset-0 z-[60] bg-slate-950/25 backdrop-blur-sm lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileOpen(false)}
          >
            <motion.nav
              initial={{ y: -20, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -16, opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              className="mx-3 mt-3 rounded-3xl border border-white/70 bg-white/95 p-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  导航
                </span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="关闭菜单"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex items-center justify-between rounded-xl px-4 py-3 text-base font-medium transition-colors",
                        active
                          ? "bg-slate-900 text-white"
                          : "text-slate-700 hover:bg-slate-100",
                      )}
                    >
                      {item.label}
                      <span className="text-xs opacity-60">→</span>
                    </Link>
                  );
                })}
              </div>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
