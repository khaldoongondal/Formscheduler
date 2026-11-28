"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AppearanceColorField({ label, name, value }: { label: string; name: string; value: string }) {
  const [hex, setHex] = useState(value);
  const id = useId();
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-2">
        <Input
          type="color"
          aria-label={`Pick ${label.toLowerCase()} color`}
          value={/^#[\da-f]{6}$/i.test(hex) ? hex : value}
          onChange={(event) => setHex(event.currentTarget.value)}
          className="p-1"
        />
        <Input
          id={id}
          name={name}
          value={hex}
          onChange={(event) => setHex(event.currentTarget.value)}
          pattern="#[0-9a-fA-F]{6}"
          maxLength={7}
          title="Enter a six-digit hex color such as #334155."
          required
          spellCheck={false}
          autoComplete="off"
          className="min-w-0 font-mono"
        />
      </div>
    </div>
  );
}
