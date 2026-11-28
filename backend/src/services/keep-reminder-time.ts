/**
 * Keep-Clock Exception — structured lists.update flag reader.
 * true only when the model emits boolean true; never inferred from prose.
 */
export function readKeepReminderTime(item: Record<string, unknown>): boolean {
  const raw = item.keep_reminder_time ?? item.keepReminderTime;
  return raw === true;
}
