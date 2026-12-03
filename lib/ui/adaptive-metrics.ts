/**
 * The numbers behind components/orbit/layout/adaptive.tsx. Pure, so they can be tested.
 *
 *   phone   under 700pt   — every iPhone, the Duo, iPad Slide Over and narrow Split View
 *   wide    700pt and up  — iPad portrait (744–1032pt), half-and-more Split View
 *   xwide   1100pt and up — iPad landscape (1133–1376pt)
 */
export const WIDE_MIN = 700;
export const XWIDE_MIN = 1100;

export type AdaptiveMetrics = {
  /** Content width (the window, minus side safe areas). */
  width: number;
  wide: boolean;
  xwide: boolean;
  /** Space between the screen edge and content. */
  gutter: number;
  /** Width left for content once the gutters are taken off. */
  inner: number;
  /** Space between columns and between stacked cards in a column. */
  columnGap: number;
};

export function adaptiveMetrics(width: number): AdaptiveMetrics {
  const w = Number.isFinite(width) && width > 0 ? width : 0;
  const wide = w >= WIDE_MIN;
  const xwide = w >= XWIDE_MIN;
  const gutter = xwide ? 40 : wide ? 32 : 16;
  return {
    width: w,
    wide,
    xwide,
    gutter,
    inner: Math.max(0, w - gutter * 2),
    columnGap: wide ? 20 : 16,
  };
}

/** How many columns of at least `minItem` fit in `available`, with `gap` between them. */
export function splitColumns(available: number, minItem: number, max: number, gap: number): number {
  if (!Number.isFinite(available) || available <= 0 || minItem <= 0) return 1;
  const n = Math.floor((available + gap) / (minItem + gap));
  return Math.max(1, Math.min(max, n));
}

/** Sheets on iPad float as a centred panel this wide (never wider than the window allows). */
export const SHEET_MAX = 640;

/** Width of a bottom sheet / modal panel: the window on a phone, a centred panel on iPad. */
export function sheetWidth(windowWidth: number): number | null {
  const m = adaptiveMetrics(windowWidth);
  if (!m.wide) return null;
  return Math.min(SHEET_MAX, m.width - m.gutter * 2);
}
