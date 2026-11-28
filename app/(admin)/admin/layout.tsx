import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getPlatformOwner } from "@/lib/auth/owner-server";
import { PRODUCT_ICONS } from "@/lib/marketing/site";
import { ScrollPositionRestorer } from "@/components/admin/scroll-position-restorer";
import { WorkspaceNavigation } from "@/components/admin/workspace-navigation";
import "./workspace.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { icons: PRODUCT_ICONS };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Never throws: non-owners simply do not see the owner link.
  const owner = await getPlatformOwner();
  return (
    <div className="jardin-ui workspace-shell">
      <ScrollPositionRestorer />
      <a href="#workspace-main" className="workspace-skip">Skip to content</a>
      <WorkspaceNavigation isOwner={Boolean(owner)} />
      <main id="workspace-main" tabIndex={-1} className="workspace-body">{children}</main>
    </div>
  );
}
