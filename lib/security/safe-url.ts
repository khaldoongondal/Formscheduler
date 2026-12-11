/**
 * Navigation-safe URL check. Pure and browser-safe (global URL only), so the
 * booking flow and the validation schemas share it.
 */

/** True only for an absolute http: or https: URL with no surrounding whitespace or control characters. */
export function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(value)) return false;
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:";
}
