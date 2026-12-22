/** Pure helpers for the filter drawer sliders (kept apart from the components so they can be tested). */

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Snaps a value to the nearest step counted from `min`, and keeps it within the range. */
export function snap(v: number, min: number, max: number, step: number): number {
  const s = Math.round((v - min) / step) * step + min;
  return clamp(Number(s.toFixed(4)), min, max);
}

/** The value under a finger `x` points from the left of a track whose usable part starts `inset` in. */
export function valueAt(x: number, width: number, inset: number, min: number, max: number, step: number): number {
  const usable = Math.max(1, width - inset * 2);
  const p = clamp((x - inset) / usable, 0, 1);
  return snap(min + p * (max - min), min, max, step);
}

/** Where a value sits along the track, 0 to 1. */
export const fraction = (v: number, min: number, max: number) => (max > min ? clamp((v - min) / (max - min), 0, 1) : 0);

/**
 * Which of two thumbs a touch at value `v` should move: the nearer one. When both sit on the
 * same value, a touch to the left takes the low thumb and a touch to the right the high one; a
 * touch right on them takes whichever can still move (the low one when both sit at `max`).
 */
export function nearerThumb(v: number, lo: number, hi: number, max = Infinity): 'lo' | 'hi' {
  const dl = Math.abs(v - lo);
  const dh = Math.abs(v - hi);
  if (dl < dh) return 'lo';
  if (dh < dl) return 'hi';
  if (v < lo) return 'lo';
  if (v > hi) return 'hi';
  return lo >= max ? 'lo' : 'hi';
}

export type YearBin = { from: number; to: number };

/** Splits a year range into at most `maxBins` equal bins (the last one may be shorter). */
export function yearBins(minYear: number, maxYear: number, maxBins = 36): YearBin[] {
  if (maxYear < minYear) return [];
  const span = maxYear - minYear + 1;
  const width = Math.max(1, Math.ceil(span / maxBins));
  const bins: YearBin[] = [];
  for (let y = minYear; y <= maxYear; y += width) bins.push({ from: y, to: Math.min(maxYear, y + width - 1) });
  return bins;
}

/**
 * Bar heights as fractions of the tallest bar. Square-root scaled, so a decade with a handful
 * of titles still shows next to recent years with thousands.
 */
export function barHeights(counts: number[]): number[] {
  const top = Math.sqrt(Math.max(0, ...counts));
  return counts.map((c) => (top > 0 ? Math.sqrt(Math.max(0, c)) / top : 0));
}
