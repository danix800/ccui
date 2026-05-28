// server/utils/cron.ts

/** Parsed cron fields (minute, hour, dom, month, dow) */
export interface CronFields {
  minute: number[];
  hour: number[];
  dom: number[];
  month: number[];
  dow: number[];
}

/**
 * Parse a single cron field into an array of matching values.
 * Supports: *, specific values, ranges (1-5), steps (star/5, 1-10/2), and lists (1,3,5).
 */
export function parseCronField(field: string, min: number, max: number): number[] {
  const values: number[] = [];

  const assertRange = (val: number, context: string): void => {
    if (val < min || val > max) {
      throw new Error(`Value ${val} is out of range ${min}-${max} in '${context}'`);
    }
  };

  for (const part of field.split(',')) {
    const trimmed = part.trim();

    // Handle step notation: */5 or 1-10/2
    const stepMatch = trimmed.match(/^(.+)\/(\d+)$/);
    if (stepMatch) {
      const step = parseInt(stepMatch[2], 10);
      let rangeStart = min;
      let rangeEnd = max;

      if (stepMatch[1] !== '*') {
        const rangeParts = stepMatch[1].split('-');
        rangeStart = parseInt(rangeParts[0], 10);
        assertRange(rangeStart, field);
        if (rangeParts.length === 2) {
          rangeEnd = parseInt(rangeParts[1], 10);
          assertRange(rangeEnd, field);
        }
      }

      for (let i = rangeStart; i <= rangeEnd; i += step) {
        values.push(i);
      }
      continue;
    }

    // Handle wildcard
    if (trimmed === '*') {
      for (let i = min; i <= max; i++) {
        values.push(i);
      }
      continue;
    }

    // Handle range: 1-5
    const rangeMatch = trimmed.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      assertRange(start, field);
      assertRange(end, field);
      for (let i = start; i <= end; i++) {
        values.push(i);
      }
      continue;
    }

    // Specific value
    const val = parseInt(trimmed, 10);
    if (!isNaN(val)) {
      assertRange(val, field);
      values.push(val);
    }
  }

  return values.sort((a, b) => a - b);
}

/** Parse a 5-field cron expression into structured fields. */
export function parseCronExpression(cron: string): CronFields | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;

  try {
    return {
      minute: parseCronField(parts[0], 0, 59),
      hour: parseCronField(parts[1], 0, 23),
      dom: parseCronField(parts[2], 1, 31),
      month: parseCronField(parts[3], 1, 12),
      dow: parseCronField(parts[4], 0, 6),
    };
  } catch {
    return null;
  }
}

/** Calculate the next fire time from a cron expression, starting from `after`. */
export function getNextFireTime(cron: string, after: Date = new Date()): Date | null {
  const fields = parseCronExpression(cron);
  if (!fields) return null;

  // Walk forward minute by minute, up to 366 days
  const maxIterations = 366 * 24 * 60;
  const candidate = new Date(after);
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  for (let i = 0; i < maxIterations; i++) {
    const m = candidate.getMinutes();
    const h = candidate.getHours();
    const dom = candidate.getDate();
    const mon = candidate.getMonth() + 1;
    const dow = candidate.getDay();

    if (
      fields.minute.includes(m) &&
      fields.hour.includes(h) &&
      fields.dom.includes(dom) &&
      fields.month.includes(mon) &&
      fields.dow.includes(dow)
    ) {
      return candidate;
    }

    candidate.setMinutes(candidate.getMinutes() + 1);
  }

  return null;
}

/** Convert a cron expression to a human-readable string. */
export function cronToHuman(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;

  const [minute, hour, dom, month, dow] = parts;

  // Every N minutes: */N * * * *
  if (hour === '*' && dom === '*' && month === '*' && dow === '*') {
    const stepMatch = minute.match(/^\*\/(\d+)$/);
    if (stepMatch) return `Every ${stepMatch[1]} min`;
    if (minute === '*') return 'Every minute';
  }

  // Hourly: M * * * *
  if (/^\d+$/.test(minute) && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    return `Hourly at :${minute.padStart(2, '0')}`;
  }

  // Daily: M H * * *
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && month === '*' && dow === '*') {
    return `Daily at ${hour}:${minute.padStart(2, '0')}`;
  }

  // Weekdays: M H * * 1-5
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && month === '*' && dow === '1-5') {
    return `Weekdays at ${hour}:${minute.padStart(2, '0')}`;
  }

  return cron;
}

const FIELD_NAMES = ['minute', 'hour', 'day-of-month', 'month', 'day-of-week'] as const;
const FIELD_RANGES: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
];

/** Validate a cron expression. Returns null if valid, error message if invalid. */
export function validateCronExpression(cron: string): string | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) {
    return `Expected 5 fields (minute hour dom month dow), got ${parts.length}`;
  }
  // Validate each field individually for better error messages
  for (let i = 0; i < 5; i++) {
    try {
      parseCronField(parts[i], FIELD_RANGES[i][0], FIELD_RANGES[i][1]);
    } catch (err) {
      return `Invalid ${FIELD_NAMES[i]} field: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  const nextFire = getNextFireTime(cron);
  if (!nextFire) {
    return 'Cron expression does not match any time in the next 366 days';
  }
  return null;
}
