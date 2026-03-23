import React, { useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RawFile {
  id: string;
  label: string;
  entryCount: number;
}

interface RawFileSelectorProps {
  files: RawFile[];
  currentFile: string;
  onFileChange: (fileId: string) => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const RawFileSelectorInner: React.FC<RawFileSelectorProps> = ({
  files,
  currentFile,
  onFileChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  if (files.length <= 1) return null;

  const selected = files.find((f) => f.id === currentFile);
  const selectedLabel = selected ? `${selected.label} (${selected.entryCount})` : currentFile;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="text-[10px] px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex items-center gap-0.5"
      >
        <span className="truncate max-w-[10rem]">{selectedLabel}</span>
        <span className="text-[8px]">▼</span>
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1 z-20 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded shadow-lg min-w-[10rem] max-h-[16rem] overflow-y-auto">
          {files.map((f) => {
            const isSelected = f.id === currentFile;
            return (
              <button
                key={f.id}
                onClick={() => {
                  onFileChange(f.id);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-1 text-[10px] transition-colors ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'
                }`}
              >
                {f.label} ({f.entryCount})
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const RawFileSelector = React.memo(RawFileSelectorInner);
