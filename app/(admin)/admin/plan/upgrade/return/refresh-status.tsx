"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export function RefreshStatus() {
  const router = useRouter();
  useEffect(() => {
    const interval = window.setInterval(() => router.refresh(), 5000);
    const timeout = window.setTimeout(() => window.clearInterval(interval), 60000);
    return () => { window.clearInterval(interval); window.clearTimeout(timeout); };
  }, [router]);
  return <Button type="button" variant="outline" onClick={() => router.refresh()}>Check status</Button>;
}
