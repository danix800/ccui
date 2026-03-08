import { useState, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

import { authenticatedFetch } from '@/utils/api';
import {
  CLAUDE_MODELS,
  CURSOR_MODELS,
  CODEX_MODELS,
  OPENCODE_MODELS,
  type ModelSystem,
} from '@shared/modelConstants';
import { isRecord } from '@shared/utils/record';

import type { PermissionRequest } from '@/types/messageHandlers';
import type { SessionListItem } from '@shared/models';

interface UseProviderStateReturn {
  provider: ModelSystem;
  cursorModel: string;
  claudeModel: string;
  codexModel: string;
  opencodeModel: string;
  setProvider: (provider: string) => void;
  setCursorModel: (model: string) => void;
  setClaudeModel: (model: string) => void;
  setCodexModel: (model: string) => void;
  setOpencodeModel: (model: string) => void;
}

export type SessionWithProvider = {
  provider?: ModelSystem;
};

function isModelSystem(value: unknown): value is ModelSystem {
  return value === 'claude' || value === 'cursor' || value === 'codex' || value === 'opencode';
}

function getCursorConfigModelId(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const record = value;
  if (record.success !== true) return null;

  const config = record.config;
  if (!isRecord(config)) return null;

  const model = config.model;
  if (!isRecord(model)) return null;

  const modelId = model.modelId;
  return typeof modelId === 'string' ? modelId : null;
}

/**
 * Hook to manage AI provider state and model selection
 * Handles provider switching, model persistence, and Cursor configuration loading
 */
export function useProviderState<TPermissionRequest = PermissionRequest>(
  selectedSession: SessionListItem | SessionWithProvider | null | undefined,
  setPendingPermissionRequests: Dispatch<SetStateAction<TPermissionRequest[]>>
): UseProviderStateReturn {
  const [provider, setProvider] = useState<ModelSystem>(() => {
    const storedProvider = localStorage.getItem('selected-provider');
    return isModelSystem(storedProvider) ? storedProvider : 'claude';
  });

  const [cursorModel, setCursorModel] = useState<string>(() => {
    return localStorage.getItem('cursor-model') ?? CURSOR_MODELS.DEFAULT;
  });

  const [claudeModel, setClaudeModel] = useState<string>(() => {
    return localStorage.getItem('claude-model') ?? CLAUDE_MODELS.DEFAULT;
  });

  const [codexModel, setCodexModel] = useState<string>(() => {
    return localStorage.getItem('codex-model') ?? CODEX_MODELS.DEFAULT;
  });

  const [opencodeModel, setOpencodeModel] = useState<string>(() => {
    return localStorage.getItem('opencode-model') ?? OPENCODE_MODELS.DEFAULT;
  });

  // Track provider transitions so we only clear approvals when provider truly changes.
  // This does not sync with the backend; it just prevents UI prompts from disappearing.
  const lastProviderRef = useRef<ModelSystem>(provider);

  // When selecting a session from Sidebar, auto-switch provider to match session's origin
  useEffect(() => {
    const sessionProvider = selectedSession?.provider;
    if (!isModelSystem(sessionProvider)) return;
    if (sessionProvider === provider) return;

    setProvider(sessionProvider);
    localStorage.setItem('selected-provider', sessionProvider);
  }, [selectedSession, provider]);

  // Clear pending permission prompts when switching providers; filter when switching sessions.
  // This does not preserve prompts across provider changes; it exists to keep the
  // Claude approval flow intact while preventing prompts from a different provider.
  useEffect(() => {
    if (lastProviderRef.current !== provider) {
      setPendingPermissionRequests([]);
      lastProviderRef.current = provider;
    }
  }, [provider, setPendingPermissionRequests]);

  // Load Cursor default model from config
  useEffect(() => {
    if (provider === 'cursor') {
      authenticatedFetch('/api/cursor/config')
        .then((res) => res.json())
        .then((data: unknown) => {
          const modelId = getCursorConfigModelId(data);
          if (!modelId) return;
          if (localStorage.getItem('cursor-model')) return;

          // Use the model from config directly
          setCursorModel(modelId);
        })
        .catch((err) => console.error('Error loading Cursor config:', err));
    }
  }, [provider]);

  // Helper function to update provider state
  const updateProvider = (newProvider: string): void => {
    if (!isModelSystem(newProvider)) return;

    setProvider(newProvider);
    localStorage.setItem('selected-provider', newProvider);
  };

  // Helper function to update model states with persistence
  const updateClaudeModel = (newModel: string): void => {
    setClaudeModel(newModel);
    localStorage.setItem('claude-model', newModel);
  };

  const updateCursorModel = (newModel: string): void => {
    setCursorModel(newModel);
    localStorage.setItem('cursor-model', newModel);
  };

  const updateCodexModel = (newModel: string): void => {
    setCodexModel(newModel);
    localStorage.setItem('codex-model', newModel);
  };

  const updateOpencodeModel = (newModel: string): void => {
    setOpencodeModel(newModel);
    localStorage.setItem('opencode-model', newModel);
  };

  return {
    provider,
    cursorModel,
    claudeModel,
    codexModel,
    opencodeModel,
    setProvider: updateProvider,
    setCursorModel: updateCursorModel,
    setClaudeModel: updateClaudeModel,
    setCodexModel: updateCodexModel,
    setOpencodeModel: updateOpencodeModel,
  };
}
