"use client";
import { useEffect, useState } from "react";
import s from "./home.module.css";

let played = false;

/** Plays the opening once per page load, and skips it when you come back from another page. */
export function IntroStage({ children }: { children: React.ReactNode }) {
  const [first] = useState(() => !played);
  useEffect(() => { played = true; }, []);
  return <div className={first ? s.intro : undefined}>{children}</div>;
}
