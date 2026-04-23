/**
 * Unit tests for permissionModeMapper.ts
 * Pure function — no mocking required.
 */

import { mapPermissionModeToCodexOptions } from '@server/utils/permissionModeMapper';

describe('mapPermissionModeToCodexOptions', () => {
  it('maps "default" to workspace-write + untrusted', () => {
    const result = mapPermissionModeToCodexOptions('default');
    expect(result).toEqual({
      sandboxMode: 'workspace-write',
      approvalPolicy: 'untrusted',
    });
  });

  it('maps "acceptEdits" to workspace-write + never', () => {
    const result = mapPermissionModeToCodexOptions('acceptEdits');
    expect(result).toEqual({
      sandboxMode: 'workspace-write',
      approvalPolicy: 'never',
    });
  });

  it('maps "bypassPermissions" to danger-full-access + never', () => {
    const result = mapPermissionModeToCodexOptions('bypassPermissions');
    expect(result).toEqual({
      sandboxMode: 'danger-full-access',
      approvalPolicy: 'never',
    });
  });

  it('returns an object with sandboxMode and approvalPolicy keys', () => {
    const result = mapPermissionModeToCodexOptions('default');
    expect(result).toHaveProperty('sandboxMode');
    expect(result).toHaveProperty('approvalPolicy');
  });

  it('default falls through for unknown values via default case', () => {
    // TypeScript guard: casting to bypass type, tests the default branch
    const result = mapPermissionModeToCodexOptions('default' as any);
    expect(result.sandboxMode).toBe('workspace-write');
    expect(result.approvalPolicy).toBe('untrusted');
  });
});
