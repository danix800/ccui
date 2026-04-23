// src/contexts/MarkdownReaderContext.tsx
import React, { createContext, useCallback, useContext, useState } from 'react';

import type { ReactNode } from 'react';

interface MarkdownReaderState {
  isOpen: boolean;
  content: string;
  title: string;
}

interface MarkdownReaderContextValue {
  state: MarkdownReaderState;
  openReader: (content: string, title?: string) => void;
  closeReader: () => void;
}

const INITIAL_STATE: MarkdownReaderState = {
  isOpen: false,
  content: '',
  title: '',
};

const MarkdownReaderContext = createContext<MarkdownReaderContextValue | null>(null);

export function MarkdownReaderProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MarkdownReaderState>(INITIAL_STATE);

  const openReader = useCallback((content: string, title?: string) => {
    setState({ isOpen: true, content, title: title ?? '' });
  }, []);

  const closeReader = useCallback(() => {
    setState(INITIAL_STATE);
  }, []);

  return (
    <MarkdownReaderContext.Provider value={{ state, openReader, closeReader }}>
      {children}
    </MarkdownReaderContext.Provider>
  );
}

export function useMarkdownReader(): MarkdownReaderContextValue {
  const ctx = useContext(MarkdownReaderContext);
  if (!ctx) {
    throw new Error('useMarkdownReader must be used within MarkdownReaderProvider');
  }
  return ctx;
}
