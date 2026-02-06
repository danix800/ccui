import { useState } from 'react';
import { authenticatedFetch, api } from '../utils/api';

export function usePRDFileOperations({ project, file, onSave, existingPRDs, setExistingPRDs }) {
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);

  const handleSave = async (content, fileName) => {
    if (!content.trim()) {
      alert('Please add content before saving.');
      return;
    }

    if (!fileName.trim()) {
      alert('Please provide a filename for the PRD.');
      return;
    }

    // Check if file already exists
    const fullFileName = fileName.endsWith('.txt') || fileName.endsWith('.md') ? fileName : `${fileName}.txt`;
    const existingFile = existingPRDs.find(prd => prd.name === fullFileName);

    console.log('Save check:', {
      fullFileName,
      existingPRDs,
      existingFile,
      isExisting: file?.isExisting,
      fileObject: file,
      shouldShowModal: existingFile && !file?.isExisting
    });

    if (existingFile && !file?.isExisting) {
      console.log('Showing overwrite confirmation modal');
      // Show confirmation modal for overwrite
      setShowOverwriteConfirm(true);
      return;
    }

    await performSave(content, fileName);
  };

  const performSave = async (content, fileName) => {
    setSaving(true);
    try {
      // Ensure filename has .txt extension
      const fullFileName = fileName.endsWith('.txt') || fileName.endsWith('.md') ? fileName : `${fileName}.txt`;

      const response = await authenticatedFetch(`/api/taskmaster/prd/${encodeURIComponent(project?.name)}`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: fullFileName,
          content
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || `Save failed: ${response.status}`);
      }

      // Show success feedback
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);

      // Update existing PRDs list
      const response2 = await api.get(`/taskmaster/prd/${encodeURIComponent(project.name)}`);
      if (response2.ok) {
        const data = await response2.json();
        setExistingPRDs(data.prds || []);
      }

      // Call the onSave callback if provided (for UI updates)
      if (onSave) {
        await onSave();
      }

    } catch (error) {
      console.error('Error saving PRD:', error);
      alert(`Error saving PRD: ${error.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = (content, fileName) => {
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const downloadFileName = fileName ? `${fileName}.txt` : 'prd.txt';
    a.download = downloadFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmOverwrite = async (content, fileName) => {
    setShowOverwriteConfirm(false);
    await performSave(content, fileName);
  };

  return {
    saving,
    saveSuccess,
    showOverwriteConfirm,
    setShowOverwriteConfirm,
    handleSave,
    handleDownload,
    handleConfirmOverwrite
  };
}