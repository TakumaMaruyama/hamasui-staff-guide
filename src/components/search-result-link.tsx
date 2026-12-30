"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Answer } from "@/src/lib/guide/ai";
import { rememberSearchPosition } from "./manual-anchor-behavior";

export function SearchResultLink({ href, children, className, answers }: { href: string; children: ReactNode; className?: string; answers?: Answer[] }) {
  return <Link href={href} className={className} onNavigate={() => rememberSearchPosition(href, answers)}>{children}</Link>;
}
