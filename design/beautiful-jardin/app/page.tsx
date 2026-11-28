"use client";
import {REGISTRY} from "@/lib/registry";
import {useState} from "react";
export default function Gallery(){return <main style={{padding:"3vw",maxWidth:1440,margin:"auto"}}><h1 style={{fontSize:"3rem"}}>Jardin workflows</h1><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,360px),1fr))",gap:24}}>{REGISTRY.map(entry=><Card key={entry.id} entry={entry}/>)}</div></main>}
function Card({entry}:{entry:typeof REGISTRY[number]}){const [variant,setVariant]=useState(entry.variants?.[0]);return <article id={entry.id} style={{background:"var(--surface)",border:"1px solid var(--line)",padding:16,borderRadius:12,minWidth:0}}><h2>{entry.title}</h2><p>{entry.caption}</p>{entry.variants && <select aria-label={entry.title+" variant"} value={variant} onChange={e=>setVariant(e.target.value)}>{entry.variants.map(v=><option key={v}>{v}</option>)}</select>}<entry.Demo variant={variant}/></article>}
