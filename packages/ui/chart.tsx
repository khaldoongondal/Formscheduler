import { useId } from "react";

export type ChartPoint = { label: string; value: number; secondary?: number };
export function Chart({
  kind,
  title,
  data,
}: {
  kind: string;
  title: string;
  data: ChartPoint[];
}) {
  const id = useId();
  const colors = ["#193c35", "#715386", "#a35b46", "#576e47", "#71687f"];
  const max = Math.max(
    1,
    ...data.map(
      (p) =>
        Math.max(0, p.value) + (kind === "stacked" ? (p.secondary ?? 0) : 0),
    ),
  );
  const total = data.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const points = data.map((p, i) => [
    10 + (i * 220) / Math.max(1, data.length - 1),
    90 - (80 * p.value) / max,
  ]);
  const line = points.map((p) => p.join(",")).join(" ");
  let offset = 0;
  return (
    <figure className="fb-chart">
      <figcaption id={id}>{title}</figcaption>
      <svg viewBox="0 0 240 100" role="img" aria-labelledby={id}>
        {["line", "spark", "area"].includes(kind) ? (
          <>
            {kind === "area" && (
              <polygon
                points={`10,90 ${line} ${points.at(-1)?.[0] ?? 10},90`}
                fill="#d9cfe8"
              />
            )}
            <polyline
              points={line}
              fill="none"
              stroke="#715386"
              strokeWidth="3"
            />
            {points.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="3" fill="#193c35">
                <title>
                  {data[i].label}: {data[i].value}
                </title>
              </circle>
            ))}
          </>
        ) : (
          data.map((p, i) => {
            const fraction = total ? Math.max(0, p.value) / total : 0;
            const start = offset;
            offset += fraction * 100;
            const width = 220 / Math.max(data.length, 1);
            if (kind === "donut")
              return (
                <circle
                  key={i}
                  cx="120"
                  cy="50"
                  r="35"
                  fill="none"
                  stroke={colors[i % 5]}
                  strokeWidth="16"
                  pathLength="100"
                  strokeDasharray={`${fraction * 100} ${100 - fraction * 100}`}
                  strokeDashoffset={-start}
                  transform="rotate(-90 120 50)"
                >
                  <title>
                    {p.label}: {p.value}
                  </title>
                </circle>
              );
            if (kind === "funnel")
              return (
                <rect
                  key={i}
                  x={120 - (100 * p.value) / max}
                  y={(i * 90) / data.length + 3}
                  width={(200 * p.value) / max}
                  height={76 / data.length}
                  fill={colors[i % 5]}
                />
              );
            return (
              <g key={i}>
                <title>
                  {p.label}: {p.value}
                </title>
                <rect
                  x={10 + i * width}
                  y={90 - (p.value / max) * 80}
                  width={width * 0.7}
                  height={(p.value / max) * 80}
                  fill={colors[0]}
                />
                {kind === "stacked" && (
                  <rect
                    x={10 + i * width}
                    y={90 - ((p.value + (p.secondary ?? 0)) / max) * 80}
                    width={width * 0.7}
                    height={((p.secondary ?? 0) / max) * 80}
                    fill={colors[1]}
                  />
                )}
              </g>
            );
          })
        )}
      </svg>
      <details>
        <summary>View data</summary>
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th>Category</th>
              <th>Value</th>
              {kind === "stacked" && <th>Secondary</th>}
            </tr>
          </thead>
          <tbody>
            {data.map((p, i) => (
              <tr key={i}>
                <th>{p.label}</th>
                <td>{p.value}</td>
                {kind === "stacked" && <td>{p.secondary ?? 0}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
