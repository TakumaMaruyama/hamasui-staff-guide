import "server-only";
import type { ManualPage } from "@/src/types/manual";
import { safetyPage } from "@/src/lib/guide/search";
import { indexPage } from "@/src/lib/notion/initial-manual";

import {
  getManualRepository,
  type CachedManualSnapshot,
} from "@/src/lib/notion";

export type ManualLoadResult =
  | { ok: true; data: CachedManualSnapshot }
  | { ok: false };

export function logManualLoadError(error: unknown): void {
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const safeDetails = {
    name: typeof record.name === "string" ? record.name : "Error",
    code: typeof record.code === "string" ? record.code : undefined,
    status: typeof record.status === "number" ? record.status : undefined,
  };
  console.error("Manual data load failed", safeDetails);
}

export async function loadManualSnapshot(force = false): Promise<ManualLoadResult> {
  try {
    const data = await getManualRepository().getSnapshot(force);
    if (data.source !== "stale" || data.warning === "index") return { ok: true, data };
    // Search excerpts and navigation must never reproduce old emergency instructions.
    const pages = data.snapshot.pages.map(page => safetyPage(page) ? indexPage(page) : page);
    return { ok: true, data: { ...data, snapshot: { ...data.snapshot, pages } } };
  } catch (error) {
    logManualLoadError(error);
    return { ok: false };
  }
}

/** A cold instance can load a single official page independently of the full refresh. */
export async function loadCurrentPage(data: CachedManualSnapshot, page: ManualPage, urgent = false) {
  if (data.source !== "stale") return { ok: true as const, page };
  try {
    const safety = urgent || safetyPage(page);
    const current = await getManualRepository().getPage(data, page, safety);
    return { ok: true as const, page: current, fallback: current === page };
  } catch (error) {
    logManualLoadError(error);
    return { ok: false as const };
  }
}
