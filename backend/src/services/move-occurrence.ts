/**
 * Past one-off occurrence move — structured lists.update flag reader.
 * true only when the model emits boolean true; never inferred from prose.
 */
export function readMoveOccurrence(item: Record<string, unknown>): boolean {
  const raw = item.move_occurrence ?? item.moveOccurrence;
  return raw === true;
}
