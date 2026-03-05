import type { UnknownRecord } from '../../../shared/models/core/common.js';

export type PermissionMode = 'manual' | 'auto_safe' | 'bypass_all';

export type PermissionPolicy = {
  mode?: PermissionMode;
  allowList?: string[];
  denyList?: string[];
} & UnknownRecord;
