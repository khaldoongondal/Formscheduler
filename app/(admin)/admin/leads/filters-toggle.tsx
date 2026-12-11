"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

/**
 * On phones the filter fields fold behind one "Filters" button (search stays visible). From 42rem up the fields
 * always show and the button is hidden (workspace.css). Until JavaScript runs the fields stay open.
 */
export function FiltersToggle({ activeCount, children }: { activeCount: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Fold only once JavaScript runs, so the fields are never unreachable.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <>
      <button
        type="button"
        className="workspace-filters-button"
        aria-expanded={open}
        aria-controls="lead-filter-fields"
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        Filters{activeCount ? ` (${activeCount})` : ""}
      </button>
      <div id="lead-filter-fields" className="workspace-filter-fields" data-open={ready ? open : undefined}>
        {children}
      </div>
    </>
  );
}
