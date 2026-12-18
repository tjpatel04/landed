import Link from "next/link";
import { EPIC_DISCLAIMER, SITE } from "@/lib/site";
import s from "./chrome.module.css";

export function Wordmark() {
  return <Link href="/" className={s.mark} aria-label={`${SITE.name} home`}>
    <svg viewBox="0 0 64 64" aria-hidden="true"><path className={s.stem} fill="var(--bus-ink)" d="M7 5H25V36L7 54Z" /><path className={s.foot} fill="var(--flight)" d="M14 60L34 40H60L50 60Z" /></svg>
    <span className={s.name}>landed</span>
  </Link>;
}

export function SiteHeader() {
  return (
    <header className={s.header}>
      <Wordmark />
      <nav className={s.nav} aria-label="Main">
        <Link href="/maps">Maps</Link>
        <Link href="/accuracy">Accuracy</Link>
      </nav>
      <Link href="/maps/fortnite-infinite" className={s.cta}>Open Drop Calc</Link>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <p>{SITE.name} never reads your game. You enter the route yourself. Check your tournament&apos;s rules before you compete.</p>
      <p>{EPIC_DISCLAIMER}</p>
    </footer>
  );
}
