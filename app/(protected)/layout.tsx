import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { staffSession } from "@/src/lib/access/session";
import { SessionGuard } from "@/src/components/session-guard";
import { Suspense } from "react";
import { MobileNavigation, MobileNavigationFallback } from "@/src/components/mobile-navigation";
import { StaffFeedback } from "@/src/components/guide/staff-feedback";
import { SiteHeader } from "@/src/components/site-header";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!await staffSession(await headers()).catch(() => null)) redirect("/register");
  return (
    <>
      <SessionGuard />
      <a className="skip-link" href="#main-content">
        本文へ移動
      </a>
      <SiteHeader />
      <main id="main-content" className="app-main" tabIndex={-1}>
        {children}
        <StaffFeedback />
      </main>
      <Suspense fallback={<MobileNavigationFallback />}>
        <MobileNavigation />
      </Suspense>
    </>
  );
}
