import type { UnknownRecord } from '@shared/models/core/common';

export type PermissionMode = 'manual' | 'auto_safe' | 'bypass_all';

export type PermissionPolicy = {
  mode?: PermissionMode;
  allowList?: string[];
  denyList?: string[];
} & UnknownRecord;
