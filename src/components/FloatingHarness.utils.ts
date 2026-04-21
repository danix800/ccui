// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TFn = (...args: any[]) => any;

export function statusBadgeVariant(
  status: string
): 'success' | 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'in_progress':
      return 'default';
    case 'pending':
      return 'secondary';
    case 'blocked':
      return 'destructive';
    case 'skipped':
      return 'outline';
    default:
      return 'secondary';
  }
}

export function statusLabel(status: string, t: TFn): string {
  switch (status) {
    case 'completed':
      return t('harness.completed', 'Completed');
    case 'in_progress':
      return t('harness.inProgress', 'In Progress');
    case 'pending':
      return t('harness.pending', 'Pending');
    case 'blocked':
      return t('harness.blocked', 'Blocked');
    case 'skipped':
      return t('harness.skipped', 'Skipped');
    default:
      return status;
  }
}
