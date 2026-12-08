// Shared member/group avatar palette: 8 distinct hues (not a single muted
// family) so people are easy to tell apart at a glance.
export const PROFILE_COLORS = ["#e85d75", "#f2a65a", "#4fb0a5", "#5b8def", "#8b6ce0", "#55b987", "#b5703d", "#4a4a68"];

const DARK_INK = "#37023c";
const LIGHT_INK = "#fefffe";

function relLuminance(hex: string): number {
  const n = hex.replace("#", "");
  const chans = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(chans[0]) + 0.7152 * lin(chans[1]) + 0.0722 * lin(chans[2]);
}

function contrastRatio(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// Text color that reads best on a palette color, picked by WCAG contrast ratio
// rather than a hardcoded light/dark split, so any new palette color just works.
export function inkOn(color: string): string {
  const l = relLuminance(color);
  const withLight = contrastRatio(l, relLuminance(LIGHT_INK));
  const withDark = contrastRatio(l, relLuminance(DARK_INK));
  return withLight >= withDark ? LIGHT_INK : DARK_INK;
}
