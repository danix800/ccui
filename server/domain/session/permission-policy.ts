export type PermissionMode = 'manual' | 'auto_safe' | 'bypass_all';

export interface PermissionPolicy {
  mode?: PermissionMode;
  allowList?: string[];
  denyList?: string[];
  [key: string]: unknown;
}
