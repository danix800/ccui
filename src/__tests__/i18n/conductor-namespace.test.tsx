import { describe, it, expect } from 'vitest';

import i18n from '@/i18n/config';

describe('i18n conductor namespace', () => {
  it('registers `conductor` in the loaded namespace list', () => {
    const namespaces = i18n.options.ns;
    expect(namespaces).toContain('conductor');
  });

  it('exposes top-level hub/inbox/floatingHub/fab sections in en', () => {
    const en = i18n.getResourceBundle('en', 'conductor') as Record<string, unknown>;
    expect(en).toBeDefined();
    expect(en).toHaveProperty('hub');
    expect(en).toHaveProperty('inbox');
    expect(en).toHaveProperty('floatingHub');
    expect(en).toHaveProperty('fab');
  });

  it('exposes top-level hub/inbox/floatingHub/fab sections in zh-CN', () => {
    const zh = i18n.getResourceBundle('zh-CN', 'conductor') as Record<string, unknown>;
    expect(zh).toBeDefined();
    expect(zh).toHaveProperty('hub');
    expect(zh).toHaveProperty('inbox');
    expect(zh).toHaveProperty('floatingHub');
    expect(zh).toHaveProperty('fab');
  });

  it('has identical key shape between en and zh-CN', () => {
    const en = i18n.getResourceBundle('en', 'conductor') as Record<string, unknown>;
    const zh = i18n.getResourceBundle('zh-CN', 'conductor') as Record<string, unknown>;

    const collectKeyPaths = (obj: unknown, prefix = ''): string[] => {
      if (!obj || typeof obj !== 'object') return [];
      return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => {
        const path = prefix ? `${prefix}.${k}` : k;
        return typeof v === 'object' && v !== null ? collectKeyPaths(v, path) : [path];
      });
    };

    expect(collectKeyPaths(en).sort()).toEqual(collectKeyPaths(zh).sort());
  });
});
