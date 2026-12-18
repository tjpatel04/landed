"use client";
import { useEffect, useRef } from "react";
import s from "./reveal.module.css";

let shared: IntersectionObserver | null = null;
const observer = () => (shared ??= new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.setAttribute("data-in", "");
    shared?.unobserve(e.target);
  }
}, { rootMargin: "0px 0px -8% 0px", threshold: .05 }));

/** Fades and lifts its content in once, the first time it scrolls into view. */
export function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = observer();
    io.observe(el);
    return () => io.unobserve(el);
  }, []);
  return <div ref={ref} className={`${s.reveal} ${className}`} style={{ "--d": `${delay}ms` } as React.CSSProperties}>{children}</div>;
}
