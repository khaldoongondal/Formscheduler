/**
 * Pure summary logic for the hourly alert (app/api/cron/alerts). No I/O.
 */

export const ALERT_WINDOW_MINUTES = 60;
/** A Whop notice still pending after this long was not processed. */
export const WHOP_PENDING_GRACE_MINUTES = 15;

/**
 * Whop journal outcomes that need no one: processed grants, benign skips and
 * notice types or plans FormBook does not act on. Everything else (wrong
 * version, mismatches, review, refund and dispute outcomes) raises an alert.
 */
export const WHOP_QUIET_OUTCOMES = [
  "pending", "activate", "end", "preserve", "duplicate", "payment_failed", "unknown_type", "wrong_plan"
] as const;

export type AlertCounts = {
  crmDeliveriesFailed: number;
  leadSessionsErrored: number;
  bookingErrorEvents: number;
  bookingAttemptsErrored: number;
  whopAttention: number;
  whopStuckPending: number;
};

const LABELS: Array<[keyof AlertCounts, string]> = [
  ["crmDeliveriesFailed", "CRM deliveries failed"],
  ["leadSessionsErrored", "lead sessions in error"],
  ["bookingErrorEvents", "booking_error events"],
  ["bookingAttemptsErrored", "booking attempts in error"],
  ["whopAttention", "Whop notices needing review (wrong version, refund, dispute, mismatch)"],
  ["whopStuckPending", "Whop notices pending over 15 minutes"]
];

export function totalAlerts(counts: AlertCounts): number {
  return LABELS.reduce((sum, [key]) => sum + counts[key], 0);
}

/** Slack text, or null when nothing needs attention. */
export function buildAlertText(counts: AlertCounts, appName = "FormBook"): string | null {
  const lines = LABELS.filter(([key]) => counts[key] > 0).map(([key, label]) => `- ${counts[key]} ${label}`);
  if (!lines.length) return null;
  return `${appName}: ${totalAlerts(counts)} problem${totalAlerts(counts) === 1 ? "" : "s"} in the last ${ALERT_WINDOW_MINUTES} minutes\n${lines.join("\n")}`;
}
