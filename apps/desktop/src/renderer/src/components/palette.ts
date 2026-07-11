/**
 * Chart palette — the dataviz skill's validated reference instance. Both modes
 * are "selected" (the dark column is the same hues stepped for the dark surface,
 * not an auto-flip). Worst adjacent CVD ΔE is 24.2 (light) / 10.3 (dark), so the
 * slot ORDER is the colorblind-safety mechanism: assign in order, never cycle a
 * 9th hue — fold overflow into "Other" instead. Validated with
 * `scripts/validate_palette.js`; re-run before changing any value.
 */

const CATEGORICAL_LIGHT = ['#2a78d6', '#1baf7a', '#eda100', '#008300', '#4a3aa7', '#e34948', '#e87ba4', '#eb6834'];
const CATEGORICAL_DARK = ['#3987e5', '#199e70', '#c98500', '#008300', '#9085e9', '#e66767', '#d55181', '#d95926'];

/** Fixed-order categorical hues for the active theme. Do not cycle past the end. */
export function categorical(dark: boolean): string[] {
  return dark ? CATEGORICAL_DARK : CATEGORICAL_LIGHT;
}

/** Reserved status colors (never reused as a series); pair with icon/label, not color alone. */
export const STATUS = {
  good: '#0ca30c',
  warning: '#fab219',
  serious: '#ec835a',
  critical: '#d03b3b',
} as const;

/** Theme-aware chart chrome (recharts renders raw SVG and can't inherit Tailwind). */
export function chartChrome(dark: boolean) {
  return {
    axis: dark ? '#898781' : '#898781',
    grid: dark ? '#2c2c2a' : '#e1e0d9',
    ink: dark ? '#ffffff' : '#0b0b0b',
    mutedInk: dark ? '#c3c2b7' : '#52514e',
    surface: dark ? '#1a1a19' : '#fcfcfb',
    tooltip: {
      backgroundColor: dark ? '#1a1a19' : '#ffffff',
      border: `1px solid ${dark ? '#2c2c2a' : '#e1e0d9'}`,
      borderRadius: 8,
      color: dark ? '#ffffff' : '#0b0b0b',
    },
  };
}
