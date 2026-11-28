import {ChevronDownSmall,ChevronRightSmall} from "./components/foundations/icons/chevrons";
import { DateRangePicker } from "./components/base/date-picker/date-range-picker";
import { DatePicker } from "./components/base/date-picker/date-picker";
import { StatusDot } from "./components/base/badges/status-dot";
import { RadioGroup } from "./components/base/radio/radio";
import { RadioCard } from "./components/base/radio/radio-card";
import { SwitchCard } from "./components/base/switch/switch-card";
import { CheckboxCard } from "./components/base/checkbox/checkbox-card";
import meta from "../publisher-catalog.json";
import { createRoot } from "react-dom/client";
import { FREE_COMPONENT_PREVIEWS } from "./components/application/docs/component-previews-free";
import { DashboardSidebar } from "./components/application/dashboard/dashboard-sidebar";
import { ImportantAlertsCard } from "./components/application/medical/important-alerts-card";
import { PatientInfoCard } from "./components/application/medical/patient-info-card";
import { ComposerLoader } from "./components/application/composer-loader/composer-loader";
import { ThemeToggle } from "./components/application/theme/theme-toggle";
import { Kbd } from "./components/base/kbd/kbd";
import { Badge } from "./components/base/badges/badge";
import { ShimmerText } from "./components/application/agent-log/agent-log";
import { Logo } from "./components/foundations/brand/logo";
import { RiHomeLine, RiCalendarLine, RiSettings4Line, RiLayoutGridLine } from "@remixicon/react";
import catalog from "./catalog.json";
const slug=decodeURIComponent(location.hash.slice(1));
const nav=[{key:"home",label:"Workspace",icon:RiHomeLine},{key:"funnels",label:"Funnels",icon:RiLayoutGridLine},{key:"calendar",label:"Bookings",icon:RiCalendarLine},{key:"settings",label:"Settings",icon:RiSettings4Line}];
import {useState} from "react";
function Sidebar(){const [selected,set]=useState("home");return <div onClick={e=>{const a=(e.target as HTMLElement).closest("a");const key=a?.getAttribute("href")?.split("#nav-")[1];if(key){e.preventDefault();set(key)}}}><DashboardSidebar fluid items={nav.map(n=>({...n,href:"#nav-"+n.key}))} selected={selected}/></div>;}
const extra:Record<string,()=>React.ReactNode>={
  "checkbox-card":()=> <CheckboxCard title="Send reminders" description="Notify guests before a booking"/>,
"switch-card":()=> <SwitchCard title="Accept bookings" description="Show available times"/>,
"radio-card":()=> <RadioGroup aria-label="Call type"><RadioCard value="discovery" title="Discovery call"/><RadioCard value="review" title="Project review"/></RadioGroup>,
"status-dot":()=> <div><StatusDot color="green"/> Connected</div>,
"date-range-picker":()=> <DateRangePicker/>,"date-picker":()=> <DatePicker/>,
"chevron-icons":()=> <div className="flex gap-3"><ChevronDownSmall/><ChevronRightSmall/></div>,
sidebar:Sidebar,"app-shell":Sidebar,"important-alerts-card":ImportantAlertsCard,"patient-info-card":PatientInfoCard,
  "theme-toggle":()=> <ThemeToggle/>,badge:()=> <Badge>Qualified</Badge>,kbd:()=> <Kbd>⌘ K</Kbd>,
  "agent-log":()=> <ShimmerText>Reading the booking record…</ShimmerText>,logo:()=> <Logo size={40}/>,
  "composer-loader":()=> <ComposerLoader active colors={["#193c35","#acbd93","#806399","#c77962"]}><span style={{padding:16}}>Checking availability</span></ComposerLoader>
};
const record=meta.find(x=>x.publisher==="BoardUI"&&x.slug===slug);const alias=record&&"previewAlias" in record?record.previewAlias:slug;
const Preview=extra[slug] ?? FREE_COMPONENT_PREVIEWS[("/components/"+alias) as keyof typeof FREE_COMPONENT_PREVIEWS];
const entry=catalog.find(e=>e.name===record?.name)??catalog.find(e=>e.url.endsWith("/"+slug)||e.name.toLowerCase().replace(/[^a-z0-9]+/g,"-")===slug);
createRoot(document.getElementById("root")!).render(Preview?<Preview/>:<section style={{padding:24}}><h2>{entry?.name}</h2><p>{entry?.description}</p><code>{entry?.url}</code></section>);
