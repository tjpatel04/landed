"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./chrome.module.css";

const TABS = [
  { href: "/", label: "Home", match: (p: string) => p === "/", icon: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" /> },
  { href: "/maps/fortnite-infinite", label: "Drop Calc", match: (p: string) => p.startsWith("/maps"), icon: <><circle cx="12" cy="10" r="3" /><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /></> },
  { href: "/accuracy", label: "Accuracy", match: (p: string) => p.startsWith("/accuracy"), icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
];

/** Phones only: the main sections within thumb reach, with labels (no icon-only tabs). */
export function TabBar() {
  const path = usePathname() ?? "/";
  return (
    <nav className={s.tabs} aria-label="Sections">
      {TABS.map((t) => {
        const on = t.match(path);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} data-on={on}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{t.icon}</svg>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
