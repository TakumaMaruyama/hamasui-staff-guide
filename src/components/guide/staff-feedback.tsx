"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { ManualLink } from "../manual-link";

const dismissedKey = "hamasui:feedback-hidden";
const changed = "hamasui:feedback-changed";
let hiddenInMemory = false;

function isDismissed() {
  try { return sessionStorage.getItem(dismissedKey) === "1"; }
  catch { return hiddenInMemory; }
}

function setDismissed(value: boolean) {
  hiddenInMemory = value;
  try {
    if (value) sessionStorage.setItem(dismissedKey, "1");
    else sessionStorage.removeItem(dismissedKey);
  } catch { /* Keep the choice in memory when storage is unavailable. */ }
  window.dispatchEvent(new Event(changed));
}

function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  window.addEventListener("pageshow", listener);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener("pageshow", listener);
  };
}

export function StaffFeedback() {
  const pathname = usePathname();
  if (pathname === "/emergency" || pathname === "/reflection" || pathname === "/request") return null;
  return <FeedbackDock home={pathname === "/"} />;
}

function FeedbackDock({ home }: { home: boolean }) {
  const dismissed = useSyncExternalStore(subscribe, isDismissed, () => false);
  if (dismissed) {
    return home ? <div className="page-container feedback-home">
      <button type="button" onClick={() => setDismissed(false)}>振り返り・要望を再表示</button>
    </div> : null;
  }
  return <nav className="feedback-dock" aria-label="振り返り・要望">
    <ManualLink href="/reflection">振り返りを書く</ManualLink>
    <ManualLink href="/request">要望を送る</ManualLink>
    <button type="button" aria-label="このタブで振り返り・要望ボタンを隠す" onClick={() => {
      setDismissed(true);
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }}>×</button>
  </nav>;
}
