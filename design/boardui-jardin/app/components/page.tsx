"use client";
import {RiLayoutGridLine} from "@remixicon/react";
import {AppShell, ComponentsCatalog} from "@/components/application/app-shell/app-shell";
export default function ComponentsPage(){return <AppShell title="Jardin component library" icon={RiLayoutGridLine} columnClassName="max-w-[964px]"><ComponentsCatalog tier="free"/></AppShell>}
