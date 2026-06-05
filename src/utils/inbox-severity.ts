// src/utils/inbox-severity.ts
//
// S6 spec §3.1 — single-source mapping from the conductor's
// {low, normal, high} (+ master_messages.priority 'urgent') vocabulary
// to S6's {low, medium, high, critical}. Toast fires only for
// high/critical (spec §8.3).

import type { InboxSeverityEffective, InboxSeverityRaw } from '@/types/inbox';

export function mapSeverity(
  severityRaw: InboxSeverityRaw | string | undefined,
  priority: string | undefined
): InboxSeverityEffective {
  // priority 'urgent' beats anything when severity is absent/unknown.
  if (priority === 'urgent') return 'critical';
  switch (severityRaw) {
    case 'low':
      return 'low';
    case 'normal':
      return 'medium';
    case 'high':
      return 'high';
    case 'critical':
      return 'critical';
    default:
      return 'medium';
  }
}

export function shouldFireToast(severity: InboxSeverityEffective): boolean {
  return severity === 'high' || severity === 'critical';
}
