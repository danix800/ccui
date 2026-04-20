/**
 * Date/time formatting utilities for message timestamps and date separators.
 */

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isYesterday(date: Date, now: Date): boolean {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return isSameDay(date, yesterday);
}

/**
 * Format a message timestamp with smart date awareness.
 *
 * - Today: time only ("10:17:22 PM")
 * - Yesterday: "Yesterday 10:17 PM" (localized)
 * - Same year: "4/18 10:17 PM" (locale-aware)
 * - Different year: "2025/4/18 10:17 PM" (locale-aware)
 */
export function formatMessageTimestamp(isoString: string, yesterdayLabel: string): string {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';

    const now = new Date();
    const timeStr = date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    if (isSameDay(date, now)) {
      return timeStr;
    }

    const shortTime = date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (isYesterday(date, now)) {
      return `${yesterdayLabel} ${shortTime}`;
    }

    if (date.getFullYear() === now.getFullYear()) {
      const dateStr = date.toLocaleDateString(undefined, {
        month: 'numeric',
        day: 'numeric',
      });
      return `${dateStr} ${shortTime}`;
    }

    const dateStr = date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    return `${dateStr} ${shortTime}`;
  } catch {
    return '';
  }
}

/**
 * Format a compact timestamp for outline panels.
 * Same logic as formatMessageTimestamp but without seconds.
 */
export function formatOutlineTimestamp(isoString: string, yesterdayLabel: string): string {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';

    const now = new Date();
    const shortTime = date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (isSameDay(date, now)) {
      return shortTime;
    }

    if (isYesterday(date, now)) {
      return `${yesterdayLabel} ${shortTime}`;
    }

    if (date.getFullYear() === now.getFullYear()) {
      const dateStr = date.toLocaleDateString(undefined, {
        month: 'numeric',
        day: 'numeric',
      });
      return `${dateStr} ${shortTime}`;
    }

    const dateStr = date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    return `${dateStr} ${shortTime}`;
  } catch {
    return '';
  }
}

/**
 * Get a human-readable label for a date, used in date separator dividers.
 *
 * - Today: "Today" (localized)
 * - Yesterday: "Yesterday" (localized)
 * - Same year: "April 18" (locale-aware)
 * - Different year: "April 18, 2025" (locale-aware)
 */
export function getDateLabel(
  isoString: string,
  todayLabel: string,
  yesterdayLabel: string
): string {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';

    const now = new Date();

    if (isSameDay(date, now)) {
      return todayLabel;
    }

    if (isYesterday(date, now)) {
      return yesterdayLabel;
    }

    if (date.getFullYear() === now.getFullYear()) {
      return date.toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
      });
    }

    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

/**
 * Check if two ISO timestamp strings fall on different calendar days.
 */
export function isDifferentDay(isoA: string | undefined, isoB: string | undefined): boolean {
  if (!isoA || !isoB) return true;
  try {
    const a = new Date(isoA);
    const b = new Date(isoB);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return true;
    return !isSameDay(a, b);
  } catch {
    return true;
  }
}
