/** Move one contact, preserving the relative order of everyone else. */
export function moveContact<T>(contacts: readonly T[], from: number, to: number): T[] {
  const next = [...contacts];
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= next.length || to >= next.length || from === to) return next;
  const [contact] = next.splice(from, 1);
  next.splice(to, 0, contact);
  return next;
}

/** The insertion slot under the pointer, adjusted for removing the dragged row. */
export function contactDropIndex(y: number, midpoints: readonly number[], from: number): number {
  const slot = midpoints.findIndex(midpoint => y < midpoint);
  const insertion = slot < 0 ? midpoints.length : slot;
  return Math.max(0, Math.min(midpoints.length - 1, insertion > from ? insertion - 1 : insertion));
}
