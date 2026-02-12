import { useState, useEffect, useRef } from 'react';

import { CLAUDE_MODELS, CURSOR_MODELS, CODEX_MODELS } from '../../shared/modelConstants';
import { authenticatedFetch } from '../utils/api';

interface UseProviderStateReturn {
  provider: any;
  cursorModel: any;
  claudeModel: any;
  codexModel: any;
  setProvider: any;
  setCursorModel: any;
  setClaudeModel: any;
  setCodexModel: any;
}

/**
 * Hook to manage AI provider state and model selection
 * Handles provider switching, model persistence, and Cursor configuration loading
 */
export function useProviderState(
  selectedSession: any,
  setPendingPermissionRequests: (requests: any[]) => void
): UseProviderStateReturn {
  const [provider, setProvider] = useState<any>(() => {
    return localStorage.getItem('selected-provider') || 'claude';
  });

  const [cursorModel, setCursorModel] = useState<any>(() => {
    return localStorage.getItem('cursor-model') || CURSOR_MODELS.DEFAULT;
  });

  const [claudeModel, setClaudeModel] = useState<any>(() => {
    return localStorage.getItem('claude-model') || CLAUDE_MODELS.DEFAULT;
  });

  const [codexModel, setCodexModel] = useState<any>(() => {
    return localStorage.getItem('codex-model') || CODEX_MODELS.DEFAULT;
  });

  // Track provider transitions so we only clear approvals when provider truly changes.
  // This does not sync with the backend; it just prevents UI prompts from disappearing.
  const lastProviderRef = useRef<any>(provider);

  // When selecting a session from Sidebar, auto-switch provider to match session's origin
  useEffect(() => {
    if (selectedSession && selectedSession.__provider && selectedSession.__provider !== provider) {
      setProvider(selectedSession.__provider);
      localStorage.setItem('selected-provider', selectedSession.__provider);
    }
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
        .then((data) => {
          if (data.success && data.config?.model?.modelId) {
            // Use the model from config directly
            const modelId = data.config.model.modelId;
            if (!localStorage.getItem('cursor-model')) {
              setCursorModel(modelId);
            }
          }
        })
        .catch((err) => console.error('Error loading Cursor config:', err));
    }
  }, [provider]);

  // Helper function to update provider state
  const updateProvider = (newProvider: any): void => {
    setProvider(newProvider);
    localStorage.setItem('selected-provider', newProvider);
  };

  // Helper function to update model states with persistence
  const updateClaudeModel = (newModel: any): void => {
    setClaudeModel(newModel);
    localStorage.setItem('claude-model', newModel);
  };

  const updateCursorModel = (newModel: any): void => {
    setCursorModel(newModel);
    localStorage.setItem('cursor-model', newModel);
  };

  const updateCodexModel = (newModel: any): void => {
    setCodexModel(newModel);
    localStorage.setItem('codex-model', newModel);
  };

  return {
    provider,
    cursorModel,
    claudeModel,
    codexModel,
    setProvider: updateProvider,
    setCursorModel: updateCursorModel,
    setClaudeModel: updateClaudeModel,
    setCodexModel: updateCodexModel,
  };
}
