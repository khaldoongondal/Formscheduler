"use client";
import {
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Chart, type ChartPoint } from "./chart";
import { RecordsTable, type RecordRow } from "./records";
import catalog from "./catalog.json";

export { catalog };
const entries: Record<string, string> = Object.assign(
  {},
  ...Object.values(catalog),
);
const demoSeries = [14, 21, 17, 29, 34].map((value, i) => ({
  label: ["Mon", "Tue", "Wed", "Thu", "Fri"][i],
  value,
  secondary: i + 4,
}));
export type AssetProps = {
  name: string;
  title?: string;
  items?: string[];
  data?: ChartPoint[];
  records?: RecordRow[];
  href?: string;
  onAction?: (action: string) => void;
  disabled?: boolean;
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
  children?: ReactNode;
  links?: Record<string, string>;
  progress?: number;
  maximum?: number;
  onFiles?: (files: File[]) => void;
};
export function Asset({
  name,
  title,
  items,
  data,
  records,
  href,
  onAction,
  disabled,
  inputProps,
  children,
  links,
  progress = 64,
  maximum = 100,
  onFiles,
}: AssetProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState("");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<string[]>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [recipe, heading, ...defaults] = (entries[name] ?? "").split("|");
  const label = title ?? heading,
    options = items ?? defaults;
  const activate = (value: string) => {
    setChoice(value);
    onAction?.(value);
  };
  if (!recipe) throw new Error("Unknown Jardin asset: " + name);
  const content = () => {
    if (name === "Signup" || name === "Contact")
      return (
        <form
          className="fb-stack"
          onSubmit={(e) => {
            e.preventDefault();
            onAction?.(
              JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
            );
            setChoice("sent");
          }}
        >
          <label>
            Work email
            <input required name="email" type="email" autoComplete="email" />
          </label>
          {name === "Contact" && (
            <label>
              Message
              <textarea name="message" required />
            </label>
          )}
          <button type="submit">
            {name === "Signup" ? label : "Send message"}
          </button>
          {choice === "sent" && <output>Submitted</output>}
        </form>
      );
    if (name === "LogoStrip")
      return (
        <ul className="fb-logo-strip">
          {[label, ...options].map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      );
    if (name === "Tooltip" || name === "ChartTooltip")
      return (
        <span className="fb-tip">
          <button type="button" aria-describedby={id}>
            {label}
          </button>
          <span role="tooltip" id={id}>
            {options[0]}
          </span>
        </span>
      );
    if (name === "Rescheduling")
      return (
        <fieldset>
          <legend>{label}</legend>
          <label>
            New date
            <input type="date" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label>
            New time
            <input type="time" onChange={(e) => setChoice(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!query || !choice}
            onClick={() => onAction?.(query + "T" + choice)}
          >
            Reschedule
          </button>
        </fieldset>
      );

    switch (recipe) {
      case "button":
      case "icon":
      case "chip":
        return (
          <button
            type="button"
            disabled={disabled}
            aria-label={label}
            onClick={() => activate(label)}
          >
            {recipe === "icon" ? "+" : label}
          </button>
        );
      case "link":
        return href ? (
          <a href={href}>{label} ↗</a>
        ) : (
          <button onClick={() => activate(label)}>{label} ↗</button>
        );
      case "split":
        return (
          <div className="fb-cluster">
            <button onClick={() => activate(label)}>{label}</button>
            <details>
              <summary aria-label="More actions">⌄</summary>
              {options.map((x) => (
                <button key={x} onClick={() => activate(x)}>
                  {x}
                </button>
              ))}
            </details>
          </div>
        );
      case "nav":
      case "crumb":
        return (
          <nav
            aria-label={name}
            className={"fb-navigation fb-navigation-" + name}
          >
            {[label, ...options].map((x) =>
              links?.[x] ? (
                <a href={links[x]} key={x}>
                  {x}
                </a>
              ) : (
                <button
                  type="button"
                  aria-current={choice === x ? "page" : undefined}
                  key={x}
                  onClick={() => activate(x)}
                >
                  {x}
                </button>
              ),
            )}
          </nav>
        );
      case "buttons":
      case "tabs":
        return (
          <div role="group" aria-label={name} className="fb-cluster">
            {[label, ...options].map((x) => (
              <button
                aria-pressed={choice === x}
                key={x}
                onClick={() => activate(x)}
              >
                {x}
              </button>
            ))}
          </div>
        );
      case "menu":
      case "tip":
        return (
          <details>
            <summary>{label}</summary>
            {options.map((x) =>
              recipe === "tip" || name === "FAQ" ? (
                <p key={x}>{x}</p>
              ) : (
                <button key={x} onClick={() => activate(x)}>
                  {x}
                </button>
              ),
            )}
          </details>
        );
      case "command":
        return (
          <div>
            <label>
              {label}
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <ul>
              {options
                .filter((x) => x.toLowerCase().includes(query.toLowerCase()))
                .map((x) => (
                  <li key={x}>
                    <button onClick={() => activate(x)}>{x}</button>
                  </li>
                ))}
            </ul>
          </div>
        );
      case "badge":
      case "label":
      case "note":
        return (
          <span className={recipe === "badge" ? "fb-badge" : undefined}>
            {label}
          </span>
        );
      case "error":
        return <p role="alert">{label}</p>;
      case "radio":
      case "multi":
        return (
          <fieldset disabled={disabled}>
            <legend>{label}</legend>
            {options.map((x) => (
              <label key={x}>
                <input
                  type={recipe === "multi" ? "checkbox" : "radio"}
                  name={id}
                  value={x}
                  onChange={() => onAction?.(x)}
                />
                {x}
              </label>
            ))}
          </fieldset>
        );
      case "select":
        return (
          <label>
            {label}
            <select
              disabled={disabled}
              onChange={(e) => activate(e.target.value)}
            >
              {options.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        );
      case "combo":
        return (
          <label>
            {label}
            <input list={id} onChange={(e) => onAction?.(e.target.value)} />
            <datalist id={id}>
              {options.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </datalist>
          </label>
        );
      case "textarea":
        return (
          <label>
            {label}
            <textarea
              disabled={disabled}
              onChange={(e) => onAction?.(e.target.value)}
            />
          </label>
        );
      case "dates":
        return (
          <fieldset>
            <legend>{label}</legend>
            <label>
              From
              <input type="date" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label>
              To
              <input
                type="date"
                min={query}
                onChange={(e) => onAction?.(e.target.value)}
              />
            </label>
          </fieldset>
        );
      case "signature":
        return (
          <fieldset>
            <legend>{label}</legend>
            <canvas
              ref={canvas}
              width={300}
              height={90}
              aria-label="Handwritten signature"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const ctx = e.currentTarget.getContext("2d");
                const rect = e.currentTarget.getBoundingClientRect();
                ctx?.beginPath();
                ctx?.moveTo(
                  ((e.clientX - rect.left) * 300) / rect.width,
                  ((e.clientY - rect.top) * 90) / rect.height,
                );
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const r = e.currentTarget.getBoundingClientRect(),
                  ctx = e.currentTarget.getContext("2d");
                ctx?.lineTo(
                  ((e.clientX - r.left) * 300) / r.width,
                  ((e.clientY - r.top) * 90) / r.height,
                );
                ctx?.stroke();
              }}
              onPointerUp={() => onAction?.(canvas.current?.toDataURL() ?? "")}
            />
            <button
              onClick={() => {
                canvas.current?.getContext("2d")?.clearRect(0, 0, 300, 90);
                onAction?.("");
              }}
            >
              Clear signature
            </button>
            <label>
              Or type your name
              <input onChange={(e) => onAction?.(e.target.value)} />
            </label>
          </fieldset>
        );
      case "file":
        return (
          <label>
            {label}
            <input
              {...inputProps}
              type="file"
              disabled={disabled}
              onChange={(e) => {
                inputProps?.onChange?.(e);
                onFiles?.(Array.from(e.target.files ?? []));
              }}
            />
          </label>
        );
      case "otp":
        return (
          <label>
            {label}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              onChange={(e) => onAction?.(e.target.value)}
            />
          </label>
        );
      case "reorder": {
        const rows = order ?? [label, ...options];
        return (
          <ol>
            {rows.map((x, i) => (
              <li key={x}>
                {x}{" "}
                {[-1, 1].map((delta) => (
                  <button
                    key={delta}
                    aria-label={`Move ${x} ${delta < 0 ? "up" : "down"}`}
                    disabled={!rows[i + delta]}
                    onClick={() => {
                      const copy = [...rows];
                      [copy[i], copy[i + delta]] = [copy[i + delta], copy[i]];
                      setOrder(copy);
                      onAction?.(JSON.stringify(copy));
                    }}
                  >
                    {delta < 0 ? "↑" : "↓"}
                  </button>
                ))}
              </li>
            ))}
          </ol>
        );
      }
      case "dialog":
      case "confirm":
      case "drawer":
      case "sheet":
        return (
          <>
            <button onClick={() => dialog.current?.showModal()}>{label}</button>
            <dialog
              ref={dialog}
              className={`fb-${recipe}`}
              aria-labelledby={id}
            >
              <h3 id={id}>{label}</h3>
              <p>{options[0]}</p>
              <form method="dialog">
                <button>Close</button>
                {recipe === "confirm" && (
                  <button onClick={() => activate("confirmed")}>Confirm</button>
                )}
              </form>
            </dialog>
          </>
        );
      case "toast":
        return (
          <>
            <button onClick={() => activate(label)}>Show notification</button>
            <output aria-live="polite">{choice}</output>
          </>
        );
      case "progress":
        return (
          <label>
            {label}
            <progress value={progress} max={maximum}>
              {Math.round((progress / maximum) * 100)}%
            </progress>
          </label>
        );
      case "spinner":
      case "skeleton":
        return (
          <div role="status">
            <span className={`fb-${recipe}`} aria-hidden="true" />
            {label}
          </div>
        );
      case "table":
        return (
          <RecordsTable
            columns={[label, options[0]]}
            rows={
              records ??
              options
                .slice(1)
                .filter((_, i) => i % 2 === 0)
                .map((v, i) => ({
                  id: String(i),
                  name: v,
                  status: options[2 * i + 2],
                }))
            }
            onBulk={
              onAction ? (ids) => onAction(JSON.stringify(ids)) : undefined
            }
          />
        );
      case "line":
      case "spark":
      case "area":
      case "bar":
      case "stacked":
      case "donut":
      case "funnel":
        return <Chart title={label} kind={recipe} data={data ?? demoSeries} />;
      case "steps":
      case "list":
      case "legend":
      case "cards":
        return (
          <ul className={`fb-${recipe}`}>
            {[label, ...options].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        );
      case "quote":
        return (
          <blockquote>
            {label}
            <footer>{options[0]}</footer>
          </blockquote>
        );
      case "avatar":
        return (
          <abbr className="fb-avatar" title={label}>
            {label
              .split(" ")
              .map((x) => x[0])
              .join("")}
          </abbr>
        );
      case "metric":
        return (
          <dl className="fb-kpi">
            <dt>{label}</dt>
            <dd>{options[0]}</dd>
          </dl>
        );
      case "hero":
      case "article":
      case "notice":
      case "state":
      case "card":
        return (
          <section className={`fb-${recipe}`}>
            <h3>{label}</h3>
            <p>{options[0]}</p>
          </section>
        );
      default:
        return (
          <label>
            {label}
            <input
              {...inputProps}
              type={recipe === "switch" ? "checkbox" : recipe}
              role={recipe === "switch" ? "switch" : undefined}
              disabled={disabled}
              onChange={(e) => {
                inputProps?.onChange?.(e);
                onAction?.(
                  ["checkbox", "switch"].includes(recipe)
                    ? String(e.target.checked)
                    : e.target.value,
                );
              }}
            />
          </label>
        );
    }
  };
  return (
    <div className="fb-asset">
      {content()}
      {children}
    </div>
  );
}
