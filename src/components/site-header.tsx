"use client";

import { ManualLink as Link } from "@/src/components/manual-link";
import { usePathname } from "next/navigation";
import { siteConfig } from "@/src/config/site";

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="site-brand" href="/" aria-label={`${siteConfig.name} ホーム`}>
          <span className="site-brand__mark" aria-hidden="true"><i /><i /><i /></span>
          {pathname === "/" ? <h1>{siteConfig.name}</h1> : <strong>{siteConfig.name}</strong>}
        </Link>

        <Link className="header-emergency" href="/emergency" aria-current={pathname === "/emergency" ? "page" : undefined}>
          <span className="guide-icon guide-icon--safety" aria-hidden="true" />安全・緊急
        </Link>
        <nav className="desktop-nav" aria-label="メインナビゲーション">
          <Link href="/" aria-current={pathname === "/" ? "page" : undefined}>ホーム</Link>
          <Link href="/coaching" aria-current={pathname === "/coaching" ? "page" : undefined}>指導を探す</Link>
          <Link href="/search" aria-current={pathname === "/search" ? "page" : undefined}>検索</Link>
          <Link href="/emergency" aria-current={pathname === "/emergency" ? "page" : undefined}>
            <span className="guide-icon guide-icon--safety" aria-hidden="true" />安全・緊急
          </Link>
          <Link
            href="/manuals"
            aria-current={pathname === "/manuals" || pathname.startsWith("/manual/") ? "page" : undefined}
          >
            すべてのマニュアル
          </Link>
        </nav>
      </div>
    </header>
  );
}
