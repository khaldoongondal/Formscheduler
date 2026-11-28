"use client";
import { useState } from "react";
export type RecordRow = {
  id: string;
  name: string;
  status: string;
  detail?: string;
};
export function RecordsTable({
  columns,
  rows,
  onBulk,
}: {
  columns: [string, string];
  rows: RecordRow[];
  onBulk?: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState<{
    column: "name" | "status";
    ascending: boolean;
  }>({ column: "name", ascending: true });
  const active = selected.filter((id) => rows.some((r) => r.id === id));
  const ordered = [...rows].sort(
    (a, b) =>
      a[sort.column].localeCompare(b[sort.column]) * (sort.ascending ? 1 : -1),
  );
  return (
    <div className="fb-records">
      {active.length > 0 && (
        <div role="status">
          {active.length} selected{" "}
          <button onClick={() => setSelected([])}>Clear selection</button>
          {onBulk && (
            <button onClick={() => onBulk(active)}>Apply to selection</button>
          )}
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                aria-label="Select all rows"
                checked={rows.length > 0 && active.length === rows.length}
                onChange={(e) =>
                  setSelected(e.target.checked ? rows.map((r) => r.id) : [])
                }
              />
            </th>
            {(["name", "status"] as const).map((col, i) => (
              <th
                key={col}
                aria-sort={
                  sort.column === col
                    ? sort.ascending
                      ? "ascending"
                      : "descending"
                    : "none"
                }
              >
                <button
                  onClick={() =>
                    setSort({
                      column: col,
                      ascending: sort.column !== col || !sort.ascending,
                    })
                  }
                >
                  {columns[i]} ↕
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((r) => (
            <tr key={r.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Select ${r.name}`}
                  checked={active.includes(r.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...active, r.id]
                        : active.filter((x) => x !== r.id),
                    )
                  }
                />
              </td>
              <td>
                <details>
                  <summary>{r.name}</summary>
                  {r.detail ?? r.status}
                </details>
              </td>
              <td>{r.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
