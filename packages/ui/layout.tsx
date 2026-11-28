import type { HTMLAttributes, ReactNode } from "react";
type BoxProps = HTMLAttributes<HTMLDivElement>;
export function Container({ className = "", ...props }: BoxProps) {
  return <div className={`fb-container ${className}`} {...props} />;
}
export function Grid({ className = "", ...props }: BoxProps) {
  return <div className={`fb-grid ${className}`} {...props} />;
}
export function Divider() {
  return <hr className="fb-divider" />;
}
export function FieldGroup({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string;
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const described =
    [help && id + "-help", error && id + "-error"].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="fb-fieldgroup">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": described,
      })}
      {help && <small id={id + "-help"}>{help}</small>}
      {error && (
        <p id={id + "-error"} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
