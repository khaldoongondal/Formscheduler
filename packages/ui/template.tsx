"use client";
import { useState } from "react";
import { Asset } from "./asset";
export function Template({
  kind,
}: {
  kind: "website" | "dashboard" | "builder" | "booking";
}) {
  const [slot, setSlot] = useState("");
  const [date, setDate] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [fields, setFields] = useState(["Email address", "Team size"]);
  if (kind === "booking")
    return (
      <section className="fb-template">
        {confirmed ? (
          <>
            <h2>Booking confirmed</h2>
            <p>
              {date} · {slot}
            </p>
            <button onClick={() => setConfirmed(false)}>Reschedule</button>
          </>
        ) : (
          <>
            <h2>Book a discovery call</h2>
            <Asset name="BookingCalendar" onAction={setDate} />
            <Asset name="SlotSelection" onAction={setSlot} />
            <button
              disabled={!slot || !date}
              onClick={() => setConfirmed(true)}
            >
              Confirm booking
            </button>
          </>
        )}
      </section>
    );
  if (kind === "builder")
    return (
      <section className="fb-template">
        <h2>Discovery call builder</h2>
        <Asset
          name="QuestionPalette"
          onAction={(x) =>
            setFields([...fields, x + " " + (fields.length + 1)])
          }
        />
        <Asset
          key={fields.length}
          name="FunnelBuilder"
          title={fields[0]}
          items={fields.slice(1)}
          onAction={(v) => setFields(JSON.parse(v))}
        />
        <Asset name="BranchingRule" />
      </section>
    );
  if (kind === "dashboard")
    return (
      <section className="fb-template">
        <h2>Funnel performance</h2>
        <div className="fb-grid">
          <Asset name="KpiTile" />
          <Asset name="KpiTile" title="Booking rate" items={["18%"]} />
        </div>
        <Asset name="LineChart" />
        <Asset name="DeliveryLog" />
      </section>
    );
  return (
    <section className="fb-template">
      <Asset name="Hero" />
      <Asset name="FeatureGrid" />
      <Asset name="ProductDemo" />
      <Asset name="FAQ" />
      <a href="#Signup">Start a funnel</a>
    </section>
  );
}
