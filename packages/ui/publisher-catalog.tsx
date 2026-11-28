"use client";
import {useState} from "react";
import items from "./publisher-catalog.json";
const directories:Record<string,string>={BoardUI:"boardui",Bencho:"bencho","Beautiful UI":"beautiful"};
const publishers=Object.keys(directories);
export function PublisherCatalog({assetBase=""}:{assetBase?:string}){
 const initial=typeof window==="undefined"?null:new URLSearchParams(window.location.search).get("item");
 const base=items.find(x=>x.publisher==="BoardUI"&&x.slug==="sidebar")!;
 const [selected,setSelected]=useState(items.find(x=>x.publisher+"/"+x.slug===initial)??base);
 const [source,setSource]=useState("All"),[query,setQuery]=useState(""),[collapsed,setCollapsed]=useState(false),[mobileOpen,setMobileOpen]=useState(false);
 const visible=items.filter(x=>(source==="All"||x.publisher===source)&&(x.name+" "+x.publisher+" "+x.slug).toLowerCase().includes(query.toLowerCase()));
 function choose(item:typeof base){setSelected(item);setMobileOpen(false);const url=new URL(location.href);url.searchParams.set("item",item.publisher+"/"+item.slug);history.replaceState(null,"",url)}
 return <section className="fb-publisher"><h2>Publisher collections</h2><button type="button" className="fb-mobile-libraries" aria-expanded={mobileOpen} onClick={()=>setMobileOpen(!mobileOpen)}>Browse components</button><div className="fb-library-shell" data-collapsed={collapsed} data-open={mobileOpen}>
 <aside aria-label="Component catalog sidebar"><button type="button" className="fb-rail-toggle" aria-label={collapsed?"Expand catalog":"Collapse catalog"} onClick={()=>setCollapsed(!collapsed)}>{collapsed?"→":"←"}</button>
 <div className="fb-library-controls"><label>Search collections<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Source<select value={source} onChange={e=>setSource(e.target.value)}>{["All",...publishers].map(x=><option key={x}>{x}</option>)}</select></label></div>
 <nav aria-label="Publisher assets">{visible.map(x=><button type="button" key={x.publisher+x.slug} title={x.publisher+" · "+x.name} aria-current={x===selected?"true":undefined} onClick={()=>choose(x)}><span aria-hidden="true">{x.name.slice(0,1)}</span><span>{x.name}<small>{x.publisher}</small></span></button>)}</nav>{!visible.length&&<p>No matching assets</p>}</aside>
 <section className="fb-component-view"><p>{selected.publisher}</p><h3>{selected.name}</h3>{"description" in selected&&<p>{selected.description}</p>}<iframe key={selected.publisher+selected.slug} title={selected.name+" interactive preview"} src={assetBase+"collections/"+directories[selected.publisher]+"/index.html#"+selected.slug}/><a href={assetBase+"collections/"+directories[selected.publisher]+"/index.html#"+selected.slug} target="_blank" rel="noreferrer">Open full-size preview ↗</a></section></div></section>
}
