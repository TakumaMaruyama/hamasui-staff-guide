"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { rememberSearchPosition } from "./manual-anchor-behavior";

export function SearchResultLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} onClick={rememberSearchPosition}>{children}</Link>;
}
