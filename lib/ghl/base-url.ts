/**
 * The only GoHighLevel API origin a connection may point at. A tenant-chosen
 * base URL would otherwise make the server send the private token to any host.
 * An exact origin allowlist is stricter than the webhook address check
 * (lib/webhooks/url-safety.ts), so that check is not layered on top.
 * Pure: global URL only.
 */
export const GHL_API_ORIGINS: readonly string[] = ["https://services.leadconnectorhq.com"];

export const GHL_BASE_URL_MESSAGE = "Use the official GoHighLevel API address, https://services.leadconnectorhq.com.";

export function isAllowedGhlBaseUrl(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    GHL_API_ORIGINS.includes(url.origin) &&
    url.username === "" &&
    url.password === "" &&
    (url.pathname === "/" || url.pathname === "") &&
    url.search === "" &&
    url.hash === ""
  );
}
