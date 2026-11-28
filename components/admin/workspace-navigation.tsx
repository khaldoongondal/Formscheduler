"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen, Cable, ContactRound, CreditCard, DoorOpen, Menu, PanelLeftClose,
  PanelLeftOpen, PanelsTopLeft, Radio, Split, Users, X
} from "lucide-react";
import { signOut } from "@/app/login/actions";
import { BrandLogo, BrandMark } from "@/components/brand/brand-logo";

const sections = [
  { name: "Studio", links: [
    { href: "/admin/funnels", label: "Booking funnels", Icon: PanelsTopLeft },
    { href: "/admin/leads", label: "Leads", Icon: ContactRound }
  ] },
  { name: "Tracking", links: [
    { href: "/admin/split-tests", label: "Split tests", Icon: Split },
    { href: "/admin/pixels", label: "Meta pixels", Icon: Radio }
  ] },
  { name: "Workspace", links: [
    { href: "/admin/connections", label: "Connections", Icon: Cable },
    { href: "/admin/plan", label: "Plan and usage", Icon: CreditCard },
    { href: "/admin/welcome", label: "Setup checklist", Icon: BookOpen }
  ] }
];
const ownerItem = { href: "/admin/clients", label: "Client management", Icon: Users };

export function WorkspaceNavigation({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const groups = sections.map(group => group.name === "Workspace" && isOwner
    ? { ...group, links: [...group.links, ownerItem] } : group);
  const current = groups.flatMap(group => group.links).find(link => pathname === link.href || pathname.startsWith(link.href + "/"));

  useEffect(() => {
    try { setCompact(localStorage.getItem("formbook:compact-sidebar") === "1"); } catch {}
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = () => { if (desktop.matches) drawer.current?.close(); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  useEffect(() => { drawer.current?.close(); }, [pathname]);
  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    try { localStorage.setItem("formbook:compact-sidebar", next ? "1" : "0"); } catch {}
  }

  function panel(mobile: boolean) {
    const collapsed = compact && !mobile;
    return <>
      <div className="workspace-sidebar-head">
        <Link href="/admin/funnels" aria-label="Formbook workspace home" className="workspace-brand">
          {collapsed ? <BrandMark /> : <BrandLogo />}
        </Link>
        {mobile && <button className="workspace-icon-button" type="button" aria-label="Close workspace menu" onClick={() => drawer.current?.close()}><X size={19} /></button>}
      </div>
      <nav aria-label="Workspace" className="workspace-nav-list">
        {groups.map(({ name, links }) => <div className="workspace-nav-group" key={name}>
          <h2 className={collapsed ? "sr-only" : "workspace-nav-heading"}>{name}</h2>
          {links.map(({ href, label, Icon }) => <Link key={href} href={href} title={collapsed ? label : undefined}
            aria-current={current?.href === href ? (pathname === href ? "page" : "location") : undefined}
            className="workspace-nav-link" onClick={mobile ? () => drawer.current?.close() : undefined}>
            <Icon size={18} strokeWidth={1.65} aria-hidden="true" />
            <span className={collapsed ? "sr-only" : undefined}>{label}</span>
          </Link>)}
        </div>)}
      </nav>
      <div className="workspace-sidebar-foot">
        {!mobile && <button type="button" className="workspace-nav-link" onClick={toggleCompact}
          title={collapsed ? "Expand sidebar" : undefined} aria-expanded={!collapsed}>
          {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          <span className={collapsed ? "sr-only" : undefined}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
        </button>}
        <form action={signOut}><button type="submit" className="workspace-nav-link" title={collapsed ? "Sign out" : undefined}>
          <DoorOpen size={18} aria-hidden="true" /><span className={collapsed ? "sr-only" : undefined}>Sign out</span>
        </button></form>
      </div>
    </>;
  }
  return <>
    <aside className="workspace-sidebar" data-compact={compact}>{panel(false)}</aside>
    <header className="workspace-mobile-bar">
      <Link href="/admin/funnels" aria-label="Formbook workspace home"><BrandLogo /></Link>
      <button type="button" className="workspace-icon-button" ref={trigger}
        aria-label="Open workspace menu" aria-expanded={open} aria-controls="workspace-drawer"
        onClick={() => { drawer.current?.showModal(); setOpen(true); }}><Menu size={22} /></button>
    </header>
    <dialog id="workspace-drawer" className="workspace-drawer" ref={drawer} aria-label="Workspace menu"
      onClose={() => { setOpen(false); if (trigger.current?.offsetParent) trigger.current.focus(); }}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="workspace-drawer-inner">{panel(true)}</div>
    </dialog>
  </>;
}
