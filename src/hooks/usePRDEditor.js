import { useState, useEffect } from 'react';
import { usePRDTemplates } from './usePRDTemplates';
import { usePRDConflictDetector } from './usePRDConflictDetector';
import { PRDFileLoader } from '../utils/PRDFileLoader';

export function usePRDEditor({ file, projectPath, project, initialContent = '', isNewFile = false }) {
  const [content, setContent] = useState(initialContent);
  const [loading, setLoading] = useState(!isNewFile);
  const [fileName, setFileName] = useState('');

  // Use extracted hooks and utilities
  const { PRD_TEMPLATE, initializeWithTemplate, generateDefaultFileName } = usePRDTemplates();
  const { existingPRDs, setExistingPRDs } = usePRDConflictDetector(project);

  // Initialize filename and load content
  useEffect(() => {
    const initializeEditor = async () => {
      // Set initial filename using extracted utility
      const initialFileName = PRDFileLoader.extractFileName(file, generateDefaultFileName);
      setFileName(initialFileName);

      // Load content
      if (isNewFile) {
        const templateContent = initializeWithTemplate();
        setContent(templateContent);
        setLoading(false);
        return;
      }

      // Load content from file using extracted utility
      setLoading(true);
      const { content: loadedContent, error } = await PRDFileLoader.loadContent(file, PRD_TEMPLATE);

      setContent(loadedContent);
      if (error) {
        console.error('File loading error:', error);
      }
      setLoading(false);
    };

    initializeEditor();
  }, [file, projectPath, isNewFile, PRD_TEMPLATE, initializeWithTemplate, generateDefaultFileName]);

  return {
    content,
    setContent,
    loading,
    fileName,
    setFileName,
    existingPRDs,
    setExistingPRDs,
    PRD_TEMPLATE
  };
}