import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useNotebooks');

interface NotebookListItem {
  id: number;
  title: string;
  updated_at: string;
}

interface Notebook {
  id: number;
  user_id: number;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface UseNotebooksReturn {
  notebooks: NotebookListItem[];
  selectedNotebook: Notebook | null;
  isLoading: boolean;
  isSaving: boolean;
  selectNotebook: (id: number) => Promise<void>;
  createNotebook: () => Promise<void>;
  updateNotebook: (fields: { title?: string; content?: string }) => void;
  deleteNotebook: (id: number) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useNotebooks(): UseNotebooksReturn {
  const [notebooks, setNotebooks] = useState<NotebookListItem[]>([]);
  const [selectedNotebook, setSelectedNotebook] = useState<Notebook | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFieldsRef = useRef<{ title?: string; content?: string } | null>(null);

  const fetchNotebooks = useCallback(async () => {
    try {
      const res = await api.notebooks.list();
      const data = await res.json();
      if (data.success) {
        setNotebooks(data.notebooks);
      }
    } catch (error) {
      log.error('Failed to fetch notebooks', { err: error });
    }
  }, []);

  const selectNotebook = useCallback(async (id: number) => {
    setIsLoading(true);
    try {
      const res = await api.notebooks.get(id);
      const data = await res.json();
      if (data.success) {
        setSelectedNotebook(data.notebook);
      }
    } catch (error) {
      log.error('Failed to fetch notebook', { err: error });
    } finally {
      setIsLoading(false);
    }
  }, []);

  const createNotebook = useCallback(async () => {
    try {
      const res = await api.notebooks.create('Untitled', '');
      const data = await res.json();
      if (data.success) {
        setSelectedNotebook(data.notebook);
        await fetchNotebooks();
      }
    } catch (error) {
      log.error('Failed to create notebook', { err: error });
    }
  }, [fetchNotebooks]);

  const doSave = useCallback(async (id: number, fields: { title?: string; content?: string }) => {
    setIsSaving(true);
    try {
      const res = await api.notebooks.update(id, fields);
      const data = await res.json();
      if (data.success) {
        setSelectedNotebook(data.notebook);
        // Update list item in-place
        setNotebooks((prev) =>
          prev
            .map((n) =>
              n.id === id
                ? { ...n, title: data.notebook.title, updated_at: data.notebook.updated_at }
                : n
            )
            .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
        );
      }
    } catch (error) {
      log.error('Failed to update notebook', { err: error });
    } finally {
      setIsSaving(false);
    }
  }, []);

  const updateNotebook = useCallback(
    (fields: { title?: string; content?: string }) => {
      if (!selectedNotebook) return;

      // Optimistic update for the selected notebook
      setSelectedNotebook((prev) => (prev ? { ...prev, ...fields } : prev));

      // Accumulate pending fields
      pendingFieldsRef.current = { ...pendingFieldsRef.current, ...fields };

      // Debounce save
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      const id = selectedNotebook.id;
      saveTimerRef.current = setTimeout(() => {
        if (pendingFieldsRef.current) {
          doSave(id, pendingFieldsRef.current);
          pendingFieldsRef.current = null;
        }
      }, 1000);
    },
    [selectedNotebook, doSave]
  );

  const deleteNotebook = useCallback(
    async (id: number) => {
      try {
        const res = await api.notebooks.delete(id);
        const data = await res.json();
        if (data.success) {
          if (selectedNotebook?.id === id) {
            setSelectedNotebook(null);
          }
          await fetchNotebooks();
        }
      } catch (error) {
        log.error('Failed to delete notebook', { err: error });
      }
    },
    [selectedNotebook, fetchNotebooks]
  );

  // Cleanup debounce timer
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        // Flush pending save
        if (pendingFieldsRef.current && selectedNotebook) {
          doSave(selectedNotebook.id, pendingFieldsRef.current);
          pendingFieldsRef.current = null;
        }
      }
    };
  }, [selectedNotebook, doSave]);

  // Initial fetch
  useEffect(() => {
    fetchNotebooks();
  }, [fetchNotebooks]);

  return {
    notebooks,
    selectedNotebook,
    isLoading,
    isSaving,
    selectNotebook,
    createNotebook,
    updateNotebook,
    deleteNotebook,
    refresh: fetchNotebooks,
  };
}
