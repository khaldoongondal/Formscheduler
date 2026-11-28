import type { HTMLAttributes } from "react";

export type JardinMotif = "iris-bank" | "willow-canopy" | "garden-at-dusk" | "folded-petals" | "iris-veil" | "willow-edge";

type ArtworkProps = HTMLAttributes<HTMLDivElement> & {
  motif: JardinMotif;
  placement?: "section" | "popup" | "card" | "edge";
  treatment?: "light" | "dark";
};

export function ArtworkSurface({motif, placement = "section", treatment = "light", className = "", children, ...props}: ArtworkProps) {
  const path = "/brand/jardin/" + motif;
  return <div {...props} className={`fb-artwork-surface ${className}`} data-placement={placement} data-treatment={treatment}>
    <picture className="fb-artwork-layer" aria-hidden="true">
      <source media="(max-width: 640px)" srcSet={path + "-mobile.webp"} />
      <img src={path + ".webp"} alt="" decoding="async" />
    </picture>
    {children}
  </div>;
}
