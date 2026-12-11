"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { WhopEnvironment } from "@/lib/whop/config";
import { beginCheckoutAction } from "./actions";

type Checkout = Exclude<Awaited<ReturnType<typeof beginCheckoutAction>>, { error: string }>;
type CheckoutHandle = {
  create: (type: "checkout", options: { buyerEmail: string; lockBuyerEmail: boolean; onReady: () => void; onError: () => void }) => {
    mount: (element: HTMLElement) => void
  };
  destroy: () => void;
};
type WhopElements = (options: { environment: WhopEnvironment }) => {
  checkout: {
    create: (options: {
      checkoutConfiguration: string;
      returnUrl: string;
      appearance: { theme: { appearance: "light"; accentColor: "jade" } };
      onComplete: (event: { result: string }) => void;
    }) => CheckoutHandle
  }
};

export function CheckoutForm({ ownerEmail }: { ownerEmail: string }) {
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [starting, setStarting] = useState(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [elementReady, setElementReady] = useState(false);
  const [error, setError] = useState("");
  const slot = useRef<HTMLDivElement>(null);
  const attemptTab = useRef("");
  const inFlight = useRef(false);

  async function start() {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    setError("");
    try {
      // Retain this tab's reservation on a reload or after returning from Whop.
      const key = "formbook_whop_tab";
      try { attemptTab.current ||= window.sessionStorage.getItem(key) || crypto.randomUUID(); } catch { attemptTab.current ||= crypto.randomUUID(); }
      try { window.sessionStorage.setItem(key, attemptTab.current); } catch { /* In-memory fallback for restricted storage. */ }
      const result = await beginCheckoutAction(attemptTab.current);
      if ("error" in result) setError(result.error);
      else if (result.email !== ownerEmail) setError("Your signed-in email has changed. Reload this page before continuing.");
      else setCheckout(result);
    } catch {
      setError("Checkout could not start. Please try again.");
    } finally {
      setStarting(false);
      inFlight.current = false;
    }
  }

  useEffect(() => {
    if (!checkout) return;
    const timer = window.setTimeout(() => {
      setCheckout(null);
      setElementReady(false);
      setError("This checkout has expired. Check your plan before starting a new payment.");
    }, Math.max(0, Date.parse(checkout.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [checkout]);

  useEffect(() => {
    if (!checkout || !scriptReady || !slot.current) return;
    const factory = (window as Window & { WhopElements?: WhopElements }).WhopElements;
    let handle: CheckoutHandle | undefined;
    let mounted = true;
    const failed = () => { if (mounted) setError("The payment form could not load. Reload this page to try again."); };
    try {
      if (!factory) throw new Error("Unavailable");
      handle = factory({ environment: checkout.environment }).checkout.create({
        checkoutConfiguration: checkout.configurationId,
        returnUrl: checkout.returnUrl,
        appearance: { theme: { appearance: "light", accentColor: "jade" } },
        onComplete: (event) => { if (mounted && event.result === "payment") window.location.assign(checkout.returnUrl); }
      });
      handle.create("checkout", {
        buyerEmail: checkout.email,
        lockBuyerEmail: true,
        onReady: () => { if (mounted) setElementReady(true); },
        onError: failed
      }).mount(slot.current);
    } catch { failed(); }
    return () => { mounted = false; handle?.destroy(); };
  }, [checkout, scriptReady]);

  return (
    <div className="min-w-0 space-y-4">
      <p className="break-words text-sm leading-6 text-slate-700">
        Pay with your FormBook owner email, <strong className="font-semibold">{ownerEmail}</strong>.
        If Whop shows a different address, switch to this email before paying.
      </p>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {checkout ? (
        <>
          <Script src="https://cdn.whop.com/elements/amber/elements.js" strategy="afterInteractive"
            data-whop-elements="" onReady={() => setScriptReady(true)}
            onError={() => setError("The payment form could not load. Reload this page to try again.")} />
          {!elementReady && !error ? <p role="status" className="text-sm text-slate-600">Loading secure checkout…</p> : null}
          <div ref={slot} aria-label="Whop payment form" className="min-w-0" />
        </>
      ) : (
        <Button type="button" disabled={starting} onClick={start}>{starting ? "Opening checkout…" : "Continue to payment"}</Button>
      )}
    </div>
  );
}
