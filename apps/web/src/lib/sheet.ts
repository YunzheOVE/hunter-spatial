export const SHEET_MIN = 74;

/** Only the live gesture can stretch. Never persist a height outside the viewport. */
export function sheetSize(requested: number, viewport: number, dragging = false) {
  const max = Math.max(SHEET_MIN, viewport - 64);
  const clamped = Math.max(SHEET_MIN, Math.min(requested, max));
  if (!dragging) return Math.round(clamped);
  const excess = requested - clamped;
  // Resist immediately at either edge, approaching 28px even on a very long drag.
  return clamped + 28 * excess / (72 + Math.abs(excess));
}
