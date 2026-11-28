import Image from "next/image";
export function Logo({size=32,className}:{size?:number;mono?:boolean;className?:string}) {return <Image src="/brand/formbook-mark.png" alt="Formbook" width={size} height={size} className={className} style={{objectFit:"contain"}}/>;}
