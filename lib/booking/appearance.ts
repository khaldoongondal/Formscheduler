/** Public booking controls have their own palette, independent of the workspace. */
export const defaultFormAppearance = {
  primary_color: "#0f172a",
  accent_color: "#475569",
  button_color: "#1e293b",
  border_radius: 8,
  logo_alignment: "left" as const
};

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const channel = (start: number) => channelLuminance(parseInt(hex.slice(start, start + 2), 16));
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Black or white always gives at least 4.5:1 against a solid sRGB button fill. */
export function formButtonInk(background: string): string {
  return luminance(background) > 0.179 ? "#000000" : "#ffffff";
}

/** Keep light accents on controls and derive a readable tint for text on white. */
export function formTextOnWhite(color: string): string {
  if (luminance(color) <= 0.1833) return color;
  const channels = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let candidate = color;
  for (let i = 1; i <= 10 && luminance(candidate) > 0.1833; i++) {
    candidate = "#" + channels.map((c) => Math.floor(c * (1 - i / 10)).toString(16).padStart(2, "0")).join("");
  }
  return candidate;
}
