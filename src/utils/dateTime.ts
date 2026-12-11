/**
 * Two-digit zero padding, shared by every date formatter in the app.
 *
 * It used to be copied inline in each function that built a date string, and
 * once more in `fileAttributes.ts`. One copy is enough, and one is what keeps
 * a formatter from disagreeing about whether a month is "1" or "01".
 */
export function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatLocalDateTime(timestamp: number | null | undefined): string {
  if (timestamp === null || timestamp === undefined || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())} ${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`;
}

export type DateFormatMode = 'application' | 'system' | 'universal';

/**
 * ISO 8601 with the local offset (2026-10-31T08:20:39-06:00). The plain local format is
 * for internal ordering, where adding an offset would only complicate comparisons.
 */
export function formatIsoWithOffset(timestamp: number | null | undefined): string {
  if (timestamp === null || timestamp === undefined || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absolute = Math.abs(offsetMinutes);
  const offset = `${sign}${padTwo(Math.floor(absolute / 60))}:${padTwo(absolute % 60)}`;
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}T${padTwo(date.getHours())}:${padTwo(date.getMinutes())}:${padTwo(date.getSeconds())}${offset}`;
}

export function formatDateTimeForDisplay(
  timestamp: number | null | undefined,
  fallbackValue: string | undefined,
  mode: DateFormatMode,
  language: string,
): string {
  const resolvedTimestamp = typeof timestamp === 'number' && Number.isFinite(timestamp)
    ? timestamp
    : fallbackValue ? Date.parse(fallbackValue) : Number.NaN;
  if (!Number.isFinite(resolvedTimestamp)) return fallbackValue || '';

  if (mode === 'universal') return formatIsoWithOffset(resolvedTimestamp);

  const date = new Date(resolvedTimestamp);
  if (mode === 'system') {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  const offset = resolvedTimestamp - Date.now();
  const dayInMs = 24 * 60 * 60 * 1000;
  if (Math.abs(offset) < dayInMs) {
    const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' });
    const absoluteSeconds = Math.abs(offset) / 1000;
    if (absoluteSeconds < 60) return relative.format(Math.round(offset / 1000), 'second');
    const absoluteMinutes = absoluteSeconds / 60;
    if (absoluteMinutes < 60) return relative.format(Math.round(offset / 60_000), 'minute');
    return relative.format(Math.round(offset / 3_600_000), 'hour');
  }

  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
