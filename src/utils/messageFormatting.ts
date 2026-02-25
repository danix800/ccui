/**
 * Message formatting utilities
 */

/**
 * Formats usage limit text to display local time instead of UTC
 * Handles both UTC time format and epoch timestamp format
 * @param text - The text to format
 * @returns Formatted text with local time
 */
export function formatUsageLimitText(text: unknown): unknown {
  try {
    if (typeof text !== 'string') return text;
    let nextText = text;

    // First handle epoch timestamp format: "Claude AI usage limit reached|<epoch>"
    nextText = nextText.replace(
      /Claude AI usage limit reached\|(\d{10,13})/g,
      (_match: string, ts: string) => {
        let timestampMs = parseInt(ts, 10);
        if (!Number.isFinite(timestampMs)) return _match;
        if (timestampMs < 1e12) timestampMs *= 1000; // seconds → ms
        const reset = new Date(timestampMs);

        // Time HH:mm in local time
        const timeStr = new Intl.DateTimeFormat(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(reset);

        // Human-readable timezone: GMT±HH[:MM] (City)
        const offsetMinutesLocal = -reset.getTimezoneOffset();
        const sign = offsetMinutesLocal >= 0 ? '+' : '-';
        const abs = Math.abs(offsetMinutesLocal);
        const offH = Math.floor(abs / 60);
        const offM = abs % 60;
        const gmt = `GMT${sign}${offH}${offM ? ':' + String(offM).padStart(2, '0') : ''}`;
        const tzId = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        const cityRaw = tzId.split('/').pop() || '';
        const city = cityRaw
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());
        const tzHuman = city ? `${gmt} (${city})` : gmt;

        // Readable date like "8 Jun 2025"
        const months = [
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'May',
          'Jun',
          'Jul',
          'Aug',
          'Sep',
          'Oct',
          'Nov',
          'Dec',
        ];
        const dateReadable = `${reset.getDate()} ${months[reset.getMonth()]} ${reset.getFullYear()}`;

        return `Claude usage limit reached. Your limit will reset at **${timeStr} ${tzHuman}** - ${dateReadable}`;
      }
    );

    // Then handle UTC time format: "You'll be able to continue your conversation at 5:39 AM UTC."
    const utcTimeRegex = /(\d{1,2}):(\d{2})\s*(AM|PM)\s*UTC/g;
    nextText = nextText.replace(
      utcTimeRegex,
      (_match: string, hours: string, minutes: string, ampm: string) => {
        try {
          // Convert to 24-hour format
          let hour = parseInt(hours);
          if (ampm === 'PM' && hour !== 12) hour += 12;
          if (ampm === 'AM' && hour === 12) hour = 0;

          // Create a UTC date object for today
          const now = new Date();
          const utcDate = new Date(
            Date.UTC(
              now.getUTCFullYear(),
              now.getUTCMonth(),
              now.getUTCDate(),
              hour,
              parseInt(minutes),
              0
            )
          );

          // If the time has already passed today, assume it's tomorrow
          if (utcDate < now) {
            utcDate.setUTCDate(utcDate.getUTCDate() + 1);
          }

          // Format in local time
          return utcDate.toLocaleTimeString(undefined, {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          });
        } catch (_e) {
          // If parsing fails, return the original match
          return _match;
        }
      }
    );

    return nextText;
  } catch {
    return text;
  }
}
