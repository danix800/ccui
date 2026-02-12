/**
 * CodeEditor hooks consolidation
 * Contains: useCodeEditorSettings, useCodeEditorExtensions, useCodeEditorToolbar
 */

import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { unifiedMergeView, getChunks } from '@codemirror/merge';
import { EditorView, ViewPlugin, showPanel } from '@codemirror/view';
import { showMinimap } from '@replit/codemirror-minimap';
import { useState, useEffect, useMemo } from 'react';

import type { Extension } from '@codemirror/state';
import type { Panel } from '@codemirror/view';
import type { Dispatch, SetStateAction } from 'react';

interface DiffInfo {
  old_string: string;
  new_string: string;
  file_path?: string;
}

interface FileWithDiff {
  diffInfo?: DiffInfo;
  path?: string;
  [key: string]: unknown;
}

interface UseCodeEditorReturn {
  isDarkMode: boolean;
  setIsDarkMode: Dispatch<SetStateAction<boolean>>;
  wordWrap: boolean;
  setWordWrap: Dispatch<SetStateAction<boolean>>;
  minimapEnabled: boolean;
  setMinimapEnabled: Dispatch<SetStateAction<boolean>>;
  showLineNumbers: boolean;
  setShowLineNumbers: Dispatch<SetStateAction<boolean>>;
  fontSize: string;
  setFontSize: Dispatch<SetStateAction<string>>;
}

interface TranslationFunction {
  (key: string): string;
}

// ============================================================
// useCodeEditorSettings
// ============================================================

export function useCodeEditorSettings(): UseCodeEditorReturn {
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const savedTheme = localStorage.getItem('codeEditorTheme');
    return savedTheme ? savedTheme === 'dark' : true;
  });

  const [wordWrap, setWordWrap] = useState<boolean>(() => {
    return localStorage.getItem('codeEditorWordWrap') === 'true';
  });

  const [minimapEnabled, setMinimapEnabled] = useState<boolean>(() => {
    return localStorage.getItem('codeEditorShowMinimap') !== 'false';
  });

  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(() => {
    return localStorage.getItem('codeEditorLineNumbers') !== 'false';
  });

  const [fontSize, setFontSize] = useState<string>(() => {
    return localStorage.getItem('codeEditorFontSize') || '14';
  });

  // Save theme preference to localStorage
  useEffect(() => {
    localStorage.setItem('codeEditorTheme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  // Save word wrap preference to localStorage
  useEffect(() => {
    localStorage.setItem('codeEditorWordWrap', wordWrap.toString());
  }, [wordWrap]);

  // Listen for settings changes from the Settings modal
  useEffect(() => {
    const handleStorageChange = () => {
      const newTheme = localStorage.getItem('codeEditorTheme');
      if (newTheme) {
        setIsDarkMode(newTheme === 'dark');
      }

      const newWordWrap = localStorage.getItem('codeEditorWordWrap');
      if (newWordWrap !== null) {
        setWordWrap(newWordWrap === 'true');
      }

      const newShowMinimap = localStorage.getItem('codeEditorShowMinimap');
      if (newShowMinimap !== null) {
        setMinimapEnabled(newShowMinimap !== 'false');
      }

      const newShowLineNumbers = localStorage.getItem('codeEditorLineNumbers');
      if (newShowLineNumbers !== null) {
        setShowLineNumbers(newShowLineNumbers !== 'false');
      }

      const newFontSize = localStorage.getItem('codeEditorFontSize');
      if (newFontSize) {
        setFontSize(newFontSize);
      }
    };

    // Listen for storage events (changes from other tabs/windows)
    window.addEventListener('storage', handleStorageChange);

    // Custom event for same-window updates
    window.addEventListener('codeEditorSettingsChanged', handleStorageChange);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('codeEditorSettingsChanged', handleStorageChange);
    };
  }, []);

  return {
    isDarkMode,
    setIsDarkMode,
    wordWrap,
    setWordWrap,
    minimapEnabled,
    setMinimapEnabled,
    showLineNumbers,
    setShowLineNumbers,
    fontSize,
    setFontSize,
  };
}

// ============================================================
// useCodeEditorExtensions
// ============================================================

/**
 * Hook for CodeEditor extensions
 * Handles language, merge view, minimap, and word wrap extensions
 */
export function useCodeEditorExtensions(
  file: FileWithDiff | undefined | null,
  showDiff: boolean,
  minimapEnabled: boolean,
  isDarkMode: boolean
) {
  // Create minimap extension with chunk-based gutters
  const minimapExtension = useMemo(() => {
    if (!file?.diffInfo || !showDiff || !minimapEnabled) return [];

    const gutters: Record<number, string> = {};

    return [
      showMinimap.compute(['doc'], (state) => {
        // Get actual chunks from merge view
        const chunksData = getChunks(state);
        const chunks = chunksData?.chunks || [];

        // Clear previous gutters
        Object.keys(gutters).forEach((key) => delete gutters[Number(key)]);

        // Mark lines that are part of chunks
        chunks.forEach((chunk) => {
          // Mark the lines in the B side (current document)
          const fromLine = state.doc.lineAt(chunk.fromB).number;
          const toLine = state.doc.lineAt(Math.min(chunk.toB, state.doc.length)).number;

          for (let lineNum = fromLine; lineNum <= toLine; lineNum++) {
            gutters[lineNum] = isDarkMode ? 'rgba(34, 197, 94, 0.8)' : 'rgba(34, 197, 94, 1)';
          }
        });

        return {
          create: () => ({ dom: document.createElement('div') }),
          displayText: 'blocks',
          showOverlay: 'always',
          gutters: [gutters],
        };
      }),
    ];
  }, [file?.diffInfo, showDiff, minimapEnabled, isDarkMode]);

  // Create extension to scroll to first chunk on mount
  const scrollToFirstChunkExtension = useMemo(() => {
    if (!file?.diffInfo || !showDiff) return [];

    return [
      ViewPlugin.fromClass(
        class {
          constructor(view: EditorView) {
            // Delay to ensure merge view is fully initialized
            setTimeout(() => {
              const chunksData = getChunks(view.state);
              const chunks = chunksData?.chunks || [];

              if (chunks.length > 0) {
                const firstChunk = chunks[0];

                // Scroll to the first chunk
                view.dispatch({
                  effects: EditorView.scrollIntoView(firstChunk.fromB, { y: 'center' }),
                });
              }
            }, 100);
          }

          update() {}
          destroy() {}
        }
      ),
    ];
  }, [file?.diffInfo, showDiff]);

  // Get language extension based on file extension
  const getLanguageExtension = (filename: string): Extension[] => {
    const ext = filename.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'js':
      case 'jsx':
      case 'ts':
      case 'tsx':
        return [javascript({ jsx: true, typescript: ext.includes('ts') })];
      case 'py':
        return [python()];
      case 'html':
      case 'htm':
        return [html()];
      case 'css':
      case 'scss':
      case 'less':
        return [css()];
      case 'json':
        return [json()];
      case 'md':
      case 'markdown':
        return [markdown()];
      default:
        return [];
    }
  };

  const getMergeExtensions = (): Extension[] => {
    if (!file?.diffInfo || !showDiff || file.diffInfo.old_string === undefined) {
      return [];
    }

    return [
      unifiedMergeView({
        original: file.diffInfo.old_string,
        mergeControls: false,
        highlightChanges: true,
        syntaxHighlightDeletions: false,
        gutter: true,
        // NOTE: NO collapseUnchanged - this shows the full file!
      }),
      ...minimapExtension,
      ...scrollToFirstChunkExtension,
    ];
  };

  const getWordWrapExtensions = (wordWrap: boolean): Extension[] => {
    return wordWrap ? [EditorView.lineWrapping] : [];
  };

  return {
    minimapExtension,
    scrollToFirstChunkExtension,
    getLanguageExtension,
    getMergeExtensions,
    getWordWrapExtensions,
  };
}

// ============================================================
// useCodeEditorToolbar
// ============================================================

/**
 * Hook for CodeEditor toolbar panel
 * Handles diff navigation, settings button, and expand button
 */
export function useCodeEditorToolbar(
  file: FileWithDiff | undefined | null,
  showDiff: boolean,
  setShowDiff: Dispatch<SetStateAction<boolean>>,
  isSidebar: boolean,
  isExpanded: boolean,
  onToggleExpand: (() => void) | undefined,
  t: TranslationFunction
): Extension[] {
  // Create editor toolbar panel - always visible
  const editorToolbarPanel = useMemo(() => {
    const createPanel = (view: EditorView): Panel => {
      const dom = document.createElement('div');
      dom.className = 'cm-editor-toolbar-panel';

      let currentIndex = 0;

      const updatePanel = () => {
        // Check if we have diff info and it's enabled
        const hasDiff = file?.diffInfo && showDiff;
        const chunksData = hasDiff ? getChunks(view.state) : null;
        const chunks = chunksData?.chunks || [];
        const chunkCount = chunks.length;

        // Build the toolbar HTML
        let toolbarHTML =
          '<div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">';

        // Left side - diff navigation (if applicable)
        toolbarHTML += '<div style="display: flex; align-items: center; gap: 8px;">';
        if (hasDiff) {
          toolbarHTML += `
            <span style="font-weight: 500;">${chunkCount > 0 ? `${currentIndex + 1}/${chunkCount}` : '0'} ${t('toolbar.changes')}</span>
            <button class="cm-diff-nav-btn cm-diff-nav-prev" title="${t('toolbar.previousChange')}" ${chunkCount === 0 ? 'disabled' : ''}>
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7" />
              </svg>
            </button>
            <button class="cm-diff-nav-btn cm-diff-nav-next" title="${t('toolbar.nextChange')}" ${chunkCount === 0 ? 'disabled' : ''}>
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          `;
        }
        toolbarHTML += '</div>';

        // Right side - action buttons
        toolbarHTML += '<div style="display: flex; align-items: center; gap: 4px;">';

        // Show/hide diff button (only if there's diff info)
        if (file?.diffInfo) {
          toolbarHTML += `
            <button class="cm-toolbar-btn cm-toggle-diff-btn" title="${showDiff ? t('toolbar.hideDiff') : t('toolbar.showDiff')}">
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                ${
                  showDiff
                    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />'
                    : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />'
                }
              </svg>
            </button>
          `;
        }

        // Settings button
        toolbarHTML += `
          <button class="cm-toolbar-btn cm-settings-btn" title="${t('toolbar.settings')}">
            <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        `;

        // Expand button (only in sidebar mode)
        if (isSidebar && onToggleExpand) {
          toolbarHTML += `
            <button class="cm-toolbar-btn cm-expand-btn" title="${isExpanded ? t('toolbar.collapse') : t('toolbar.expand')}">
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                ${
                  isExpanded
                    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25" />'
                    : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />'
                }
              </svg>
            </button>
          `;
        }

        toolbarHTML += '</div>';
        toolbarHTML += '</div>';

        dom.innerHTML = toolbarHTML;

        // Attach event listeners for diff navigation
        if (hasDiff) {
          const prevBtn = dom.querySelector('.cm-diff-nav-prev');
          const nextBtn = dom.querySelector('.cm-diff-nav-next');

          prevBtn?.addEventListener('click', () => {
            if (chunks.length === 0) return;
            currentIndex = currentIndex > 0 ? currentIndex - 1 : chunks.length - 1;

            const chunk = chunks[currentIndex];
            if (chunk) {
              view.dispatch({
                effects: EditorView.scrollIntoView(chunk.fromB, { y: 'center' }),
              });
            }
            updatePanel();
          });

          nextBtn?.addEventListener('click', () => {
            if (chunks.length === 0) return;
            currentIndex = currentIndex < chunks.length - 1 ? currentIndex + 1 : 0;

            const chunk = chunks[currentIndex];
            if (chunk) {
              view.dispatch({
                effects: EditorView.scrollIntoView(chunk.fromB, { y: 'center' }),
              });
            }
            updatePanel();
          });
        }

        // Attach event listener for toggle diff button
        if (file?.diffInfo) {
          const toggleDiffBtn = dom.querySelector('.cm-toggle-diff-btn');
          toggleDiffBtn?.addEventListener('click', () => {
            setShowDiff(!showDiff);
          });
        }

        // Attach event listener for settings button
        const settingsBtn = dom.querySelector('.cm-settings-btn');
        settingsBtn?.addEventListener('click', () => {
          if ((window as any).openSettings) {
            (window as any).openSettings('appearance');
          }
        });

        // Attach event listener for expand button
        if (isSidebar && onToggleExpand) {
          const expandBtn = dom.querySelector('.cm-expand-btn');
          expandBtn?.addEventListener('click', () => {
            onToggleExpand();
          });
        }
      };

      updatePanel();

      return {
        top: true,
        dom,
        update: updatePanel,
      };
    };

    return [showPanel.of(createPanel)];
  }, [file?.diffInfo, showDiff, setShowDiff, isSidebar, isExpanded, onToggleExpand, t]);

  return editorToolbarPanel;
}
