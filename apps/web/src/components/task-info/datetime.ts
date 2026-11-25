import type { LocalDateTime } from '@ovoproject/core';

/** Wall-clock `YYYY-MM-DDTHH:mm:ss` -> value of an `<input type="datetime-local">` (`YYYY-MM-DDTHH:mm`). */
export const toDateTimeInput = (value: LocalDateTime | null | undefined): string => (value ? value.slice(0, 16) : '');

/** Input value (with or without seconds) -> wall-clock string; null when empty or malformed. */
export const fromDateTimeInput = (value: string): LocalDateTime | null => {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(value.trim());
  return m ? `${m[1]}:${m[2] ?? '00'}` : null;
};
