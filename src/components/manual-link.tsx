"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { createPortal } from "react-dom";
import { ManualLoading } from "./manual-loading";

function PendingNavigation() {
  const { pending } = useLinkStatus();
  return pending ? createPortal(<ManualLoading />, document.body) : null;
}

export function ManualLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props}>
    {children}
    <PendingNavigation />
  </Link>;
}
