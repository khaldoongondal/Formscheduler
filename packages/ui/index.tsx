import type { HTMLAttributes, ReactNode } from "react";

type LayoutProps = HTMLAttributes<HTMLDivElement>;

export function Surface({
  tone = "paper",
  className = "",
  ...props
}: LayoutProps & { tone?: "paper" | "forest" }) {
  return (
    <div {...props} className={`fb-jardin ${className}`} data-surface={tone} />
  );
}

export function Stack({ className = "", ...props }: LayoutProps) {
  return <div {...props} className={`fb-stack ${className}`} />;
}

export function Cluster({ className = "", ...props }: LayoutProps) {
  return <div {...props} className={`fb-cluster ${className}`} />;
}

export function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <dl className="fb-kpi">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </dl>
  );
}
export * from "./asset";
export * from "./components";
export { Chart } from "./chart";
export { RecordsTable } from "./records";
export { Gallery } from "./gallery";
export { Template } from "./template";
export { Container, Grid, Divider, FieldGroup } from "./layout";
export { default as brandAssets } from "./brand-assets.json";

export {PublisherCatalog} from "./publisher-catalog";
export { ArtworkSurface, type JardinMotif } from "./artwork-surface";
