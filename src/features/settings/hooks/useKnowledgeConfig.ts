// src/features/settings/hooks/useKnowledgeConfig.ts
import { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useKnowledgeConfig');

export interface ConfigItem {
  key: string;
  value: number;
  minBound: number;
  maxBound: number;
  step: number;
  isBoolean: boolean;
  updatedAt: string | null;
  updatedBy: string;
  type?: 'number' | 'enum';
  enumOptions?: Array<{ value: string; label: string }>;
  stringValue?: string;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export function useKnowledgeConfig() {
  const [configs, setConfigs] = useState<ConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const fetchConfigs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await authenticatedFetch('/api/settings/knowledge');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { configs: ConfigItem[] };
      setConfigs(data.configs);
      setError(null);
    } catch (err) {
      log.error('Failed to fetch knowledge config', { err });
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfigs();
  }, [fetchConfigs]);

  const updateLocal = useCallback((key: string, value: number | string) => {
    setConfigs((prev) =>
      prev.map((c) => {
        if (c.key !== key) return c;
        if (typeof value === 'string') return { ...c, stringValue: value };
        return { ...c, value };
      })
    );
    setSaveStatus('idle');
  }, []);

  const save = useCallback(async () => {
    try {
      setSaveStatus('saving');
      const payload: Record<string, number | string> = {};
      for (const c of configs) {
        payload[c.key] = c.type === 'enum' ? (c.stringValue ?? '') : c.value;
      }
      const res = await authenticatedFetch('/api/settings/knowledge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ configs: payload }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { configs: ConfigItem[] };
      setConfigs(data.configs);
      setSaveStatus('saved');
      setError(null);
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch (err) {
      log.error('Failed to save knowledge config', { err });
      setError(err instanceof Error ? err.message : 'Save failed');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, [configs]);

  const resetToDefaults = useCallback(async () => {
    try {
      setSaveStatus('saving');
      const res = await authenticatedFetch('/api/settings/knowledge', { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json()) as { error: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { configs: ConfigItem[] };
      setConfigs(data.configs);
      setSaveStatus('saved');
      setError(null);
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch (err) {
      log.error('Failed to reset knowledge config', { err });
      setError(err instanceof Error ? err.message : 'Reset failed');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, []);

  const getConfig = useCallback(
    (key: string): ConfigItem | undefined => configs.find((c) => c.key === key),
    [configs]
  );

  return { configs, loading, saveStatus, error, updateLocal, save, resetToDefaults, getConfig };
}
