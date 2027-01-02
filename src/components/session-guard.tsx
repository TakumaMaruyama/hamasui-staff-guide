"use client";

import { useEffect } from "react";

// A page restored from the browser history must pass through the server again.
export function SessionGuard() {
  useEffect(() => {
    const hide = () => { document.body.hidden = true; };
    let latest = 0;
    const check = async () => {
      const revision = ++latest;
      try {
        const response = await fetch("/api/access", { method: "HEAD", cache: "no-store", redirect: "error" });
        if (revision !== latest) return;
        if (response.status === 204) {
          document.body.hidden = false;
          return;
        }
      } catch {
        if (revision !== latest) return;
      }
      hide();
      location.replace("/register");
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void check();
    };
    const visible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", check);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", check);
    };
  }, []);
  return null;
}
