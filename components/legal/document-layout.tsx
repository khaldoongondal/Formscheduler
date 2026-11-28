import { ArtworkSurface } from "@formbook/ui";
import type { ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand/brand-logo";
import styles from "./document-layout.module.css";

export function DocumentMasthead() {
  return (
    <header className={styles.masthead}>
      <Link href="/" aria-label="FormBook home">
        <BrandLogo className={styles.logo} />
      </Link>
      <Link className={styles.signin} href="/login">Sign in</Link>
    </header>
  );
}

export function LegalNavigation({ current }: { current?: string }) {
  return (
    <nav aria-label="Legal documents" className={styles.legalNav}>
      {[
        ["/terms", "Terms"],
        ["/privacy", "Privacy"],
        ["/dpa", "Data Processing Addendum"]
      ].map(([href, label]) => (
        <Link href={href} key={href} aria-current={current === href ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

export function DocumentHero({ children }: { children: ReactNode }) {
  return (
    <header>
      <ArtworkSurface motif="willow-canopy" className={styles.hero}>
        <div className={styles.heroCopy}>{children}</div>
      </ArtworkSurface>
    </header>
  );
}
