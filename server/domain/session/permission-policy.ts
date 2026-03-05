import type { UnknownRecord } from '../../utils/unknown-record.js';

export type PermissionMode = 'manual' | 'auto_safe' | 'bypass_all';

export type PermissionPolicy = {
  mode?: PermissionMode;
  allowList?: string[];
  denyList?: string[];
} & UnknownRecord;
