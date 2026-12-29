"use client";

import { useEffect } from "react";

function revealHashTarget(): void {
  let id: string;
  try {
    id = decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return;
  }
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  let parent = target.parentElement;
  while (parent) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
    parent = parent.parentElement;
  }
  window.requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
}

export function ManualAnchorBehavior() {
  useEffect(() => {
    const schedule = () => window.setTimeout(revealHashTarget, 0);
    schedule();
    window.addEventListener("hashchange", schedule);
    window.addEventListener("popstate", schedule);
    window.addEventListener("pageshow", schedule);
    return () => {
      window.removeEventListener("hashchange", schedule);
      window.removeEventListener("popstate", schedule);
      window.removeEventListener("pageshow", schedule);
    };
  }, []);
  return null;
}

const SEARCH_SCROLL_KEY = "staff-guide-search-scroll";

export function SearchScrollRestoration() {
  useEffect(() => {
    const restore = () => {
      const saved = window.sessionStorage.getItem(SEARCH_SCROLL_KEY);
      if (saved === null) return;
      window.sessionStorage.removeItem(SEARCH_SCROLL_KEY);
      const y = Number(saved);
      if (Number.isFinite(y) && y >= 0) window.requestAnimationFrame(() => window.scrollTo(0, y));
    };
    const timeout = window.setTimeout(restore, 0);
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", restore);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", restore);
    };
  }, []);
  return null;
}

export function rememberSearchPosition(): void {
  try {
    window.sessionStorage.setItem(SEARCH_SCROLL_KEY, String(window.scrollY));
  } catch {
    // Browser storage is optional; native history restoration still applies.
  }
}
