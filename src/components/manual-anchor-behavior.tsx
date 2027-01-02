"use client";

import { useEffect, useState } from "react";
import { ManualLink as Link } from "@/src/components/manual-link";
import type { Answer } from "@/src/lib/guide/ai";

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
  window.requestAnimationFrame(() => {
    const practice = target.matches(".manual-practice li");
    target.scrollIntoView({ block: "start", behavior: practice ? "instant" : "auto" });
    if (practice) {
      target.animate([{ backgroundColor: "#fff0bc" }, { backgroundColor: "transparent" }], {
        duration: 2200, easing: "ease-out",
      });
    }
  });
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

type SearchPosition = { query: string; article: string; y: number; created: number };
const expiry = 5 * 60_000;
let returnedAnswers: { created: number; answers: Answer[] } | undefined;

export function restoreAnswers(query: string) {
  const saved = searchPosition();
  if (saved?.query !== query || saved.created !== returnedAnswers?.created) return;
  return returnedAnswers.answers;
}

function searchPosition(): SearchPosition | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(SEARCH_SCROLL_KEY) ?? "null");
    if (typeof value?.query === "string" && value.query.length <= 120
      && typeof value.article === "string" && Number.isFinite(value.y) && value.y >= 0
      && Number.isFinite(value.created) && value.created <= Date.now() && Date.now() - value.created < expiry) return value;
  } catch {
    // Browser storage is optional.
  }
}

export function SearchReturn() {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = searchPosition();
      if (saved?.article === window.location.pathname) setQuery(saved.query);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  return query ? <Link className="search-return" replace href={"/search?q=" + encodeURIComponent(query)}>
    ← 検索結果に戻る
  </Link> : null;
}

export function SearchScrollRestoration({ query }: { query: string }) {
  useEffect(() => {
    let observer: ResizeObserver | undefined;
    const stop = () => observer?.disconnect();
    const restore = () => {
      stop();
      const saved = searchPosition();
      returnedAnswers = undefined;
      try { sessionStorage.removeItem(SEARCH_SCROLL_KEY); } catch { return; }
      if (!saved) return;
      if (saved.query !== query) return;
      // The feed may still be loading when the search page has mounted.
      // Restore again if the initial document was too short for the saved offset.
      observer = new ResizeObserver(() => {
        window.scrollTo({ top: saved.y, behavior: "instant" });
        if (window.scrollY >= saved.y - 1) stop();
      });
      observer.observe(document.body);
    };
    const timeout = window.setTimeout(restore, 0);
    window.addEventListener("wheel", stop);
    window.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", restore);
    return () => {
      window.clearTimeout(timeout);
      stop();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", restore);
    };
  }, [query]);
  return null;
}

export function rememberSearchPosition(href: string, answers?: Answer[]): void {
  try {
    const query = new URLSearchParams(window.location.search).get("q")?.slice(0, 120);
    if (!query || window.location.pathname !== "/search" || !href.startsWith("/manual/")) return;
    const saved = { query, article: href.split("#")[0], y: window.scrollY, created: Date.now() };
    returnedAnswers = answers ? { created: saved.created, answers } : undefined;
    if (answers) window.setTimeout(() => {
      if (returnedAnswers?.created === saved.created) returnedAnswers = undefined;
    }, expiry);
    sessionStorage.setItem(SEARCH_SCROLL_KEY, JSON.stringify(saved));
  } catch {
    // Native history restoration still applies.
  }
}
