export function clampSheetOffset(offset: number, travel: number) {
  return Math.max(0, Math.min(Math.max(0, travel), offset));
}

/** Snap to a complete position; small movements stay near their original position. */
export function expandedAfterDrag(offset: number, travel: number, distance: number, durationMs: number) {
  if (travel <= 0) return true;
  const velocity = distance / Math.max(1, durationMs);
  if (Math.abs(distance) >= 60 || (Math.abs(distance) >= 12 && Math.abs(velocity) > 0.45)) return distance < 0;
  return clampSheetOffset(offset, travel) < travel / 2;
}
