/**
 * Size- and weight-aware tracking (CSS letter-spacing) for Bloxwap Sans.
 *
 * Bloxwap's built-in spacing is tuned for text at every weight, so body and UI sizes need no tracking. Larger sizes can
 * tighten slightly. The curve has the shape of Inter's published Dynamic Metrics formula (a + b·e^(c·size)), with a
 * shallower floor because Bloxwap ships no display master: -0.016em instead of -0.0223em, crossing zero near 13px and
 * reaching +0.010em at 10px. Heavy weights are already tighter, so negative tracking eases off as weight rises:
 * full at 400, 0.7× at 600, 0.55× at 700 and 0.25× at 900. No metrics from another font were used.
 */
export const BW_TRACKING_FLOOR = -0.016;
export const BW_TRACKING_AMPLITUDE = 0.15;
export const BW_TRACKING_DECAY = -0.1745;
/** Weight where weight easing starts (full tightening at and below it). */
export const BW_TRACKING_EASE_FROM = 400;
/** Weight range over which the easing reaches its maximum. */
export const BW_TRACKING_EASE_SPAN = 500;
/** Share of the negative tracking removed at the heaviest weight. */
export const BW_TRACKING_EASE_MAX = 0.75;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Recommended letter-spacing in em for Bloxwap Sans at `sizePx` and `weight`, rounded to 0.001em. */
export function bwTracking(sizePx: number, weight = 400): number {
  const base = BW_TRACKING_FLOOR + BW_TRACKING_AMPLITUDE * Math.exp(BW_TRACKING_DECAY * sizePx);
  const value = base > 0
    ? base
    : base * (1 - BW_TRACKING_EASE_MAX * clamp01((weight - BW_TRACKING_EASE_FROM) / BW_TRACKING_EASE_SPAN));
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/** `bwTracking` as a CSS value, e.g. `'-0.011em'`, or `'0'` when no tracking is needed. */
export function bwTrackingCss(sizePx: number, weight = 400): string {
  const value = bwTracking(sizePx, weight);
  return value === 0 ? '0' : `${value}em`;
}
