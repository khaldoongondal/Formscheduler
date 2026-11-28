const fs=require("node:fs"),path=require("node:path");
const {createRequire}=require("node:module");
const esbuild=require("esbuild");
const root=__dirname;
const output=path.resolve(root,"../packages/ui/collections");
const nextShim={name:"catalog-next",setup(build){build.onResolve({filter:/^next\/(image|link|navigation)$/},r=>({path:r.path,namespace:"catalog-next"}));build.onLoad({filter:/.*/,namespace:"catalog-next"},r=>({loader:"tsx",resolveDir:build.initialOptions.absWorkingDir,contents:r.path.endsWith("navigation")?'export const usePathname=()=>"/components";export const useRouter=()=>({push:()=>{},replace:()=>{},back:()=>history.back()});':r.path.endsWith("image")?'export default function Image({priority,fill,unoptimized,quality,loader,placeholder,blurDataURL,src,...props}){return <img {...props} src={String(src).replace(/^\\//,"./")} />;}':'export default function Link({prefetch,replace,scroll,href,...props}){return <a {...props} href={href}/>;}'}));}};
async function build(name){
 const cwd=path.join(root,name+"-jardin"),dest=path.join(output,name);fs.mkdirSync(dest,{recursive:true});
 const load=createRequire(path.join(cwd,"package.json"));
 const ben=name==="bencho";
 await esbuild.build({absWorkingDir:cwd,entryPoints:[ben?"playground/main.tsx":"catalog-preview.tsx"],bundle:true,jsx:"automatic",minify:true,define:{"process.env.NODE_ENV":'"production"'},outfile:path.join(dest,"preview.js"),loader:{".woff2":"file",".svg":"dataurl",".png":"dataurl",".webp":"dataurl"},plugins:[nextShim],legalComments:"eof",logLevel:"warning"});
 if(!ben){
  const postcss=load("postcss"),tw=load("@tailwindcss/postcss"),rel=name==="boardui"?"styles/globals.css":"app/globals.css",source=path.join(cwd,rel);
  const css=await postcss([tw({base:cwd,optimize:true})]).process(fs.readFileSync(source,"utf8"),{from:source,to:path.join(dest,"preview.css")});
  fs.writeFileSync(path.join(dest,"preview.css"),css.css.replaceAll('url("/brand/','url("./brand/'));
  if(name==="boardui")fs.cpSync(path.join(cwd,"public"),dest,{recursive:true});
  else {fs.cpSync(path.join(cwd,"app/fonts"),path.join(dest,"fonts"),{recursive:true});fs.mkdirSync(path.join(dest,"brand"),{recursive:true});fs.copyFileSync(path.resolve(root,"../packages/ui/assets/jardin-brushwork.webp"),path.join(dest,"brand/jardin-brushwork.webp"));}
 }
 fs.writeFileSync(path.join(dest,"index.html"),'<!doctype html><html lang="en" data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Formbook Jardin preview</title><link rel="stylesheet" href="preview.css"><style>html,body{margin:0;min-height:100%;color:#193c35;background:#f5f5ed;font-family:"DM Sans",sans-serif}#root{position:relative;min-height:400px;padding:16px;box-sizing:border-box;isolation:isolate}#root>section{max-width:100%}.pg-stage{min-height:320px}</style><div id="root"></div><script src="preview.js"></script></html>');
}
Promise.all(["boardui","bencho","beautiful"].map(build)).catch(e=>{console.error(e);process.exitCode=1});
