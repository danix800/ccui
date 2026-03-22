import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import type { BranchOption } from '@/features/chat/utils/branchOptions';

interface BranchSelectorProps {
  options: BranchOption[];
  selected: BranchOption | null;
  onSelect: (branch: BranchOption) => void;
}

const BranchSelectorInner: React.FC<BranchSelectorProps> = ({ options, selected, onSelect }) => {
  const { t } = useTranslation('chat');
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

  if (options.length <= 1) return null;

  // Group by segment
  const segments = new Map<number, BranchOption[]>();
  for (const opt of options) {
    if (!segments.has(opt.segmentIndex)) segments.set(opt.segmentIndex, []);
    segments.get(opt.segmentIndex)!.push(opt);
  }

  const selectedLabel = selected
    ? selected.label === 'main'
      ? t('outline.branch.mainChain')
      : `${t('outline.branch.label')} ${selected.label}`
    : t('outline.branch.mainChain');

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors flex items-center gap-0.5 ${
          selected?.isActive
            ? 'border-green-400 dark:border-green-600 text-green-600 dark:text-green-400'
            : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
        }`}
      >
        <span className="truncate max-w-[6rem]">
          {selectedLabel}
          {selected?.isActive ? ' ✦' : ''}
        </span>
        <span className="text-[8px]">▼</span>
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 z-20 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded shadow-lg min-w-[10rem] max-h-[16rem] overflow-y-auto">
          {[...segments.entries()].map(([segIdx, branches]) => (
            <div key={segIdx}>
              <div className="px-2 py-1 text-[9px] text-gray-400 dark:text-gray-500 font-medium border-b border-gray-100 dark:border-gray-700">
                {t('outline.segment.title', { index: segIdx + 1 })}
              </div>
              {branches.map((branch) => {
                const isSelected = selected?.id === branch.id;
                const branchLabel =
                  branch.label === 'main'
                    ? t('outline.branch.mainChain')
                    : `${t('outline.branch.label')} ${branch.label}`;
                // Indent based on hierarchy depth (count dots in label)
                const depth =
                  branch.label === 'main' ? 0 : (branch.label.match(/\./g) || []).length;
                return (
                  <button
                    key={branch.id}
                    disabled={branch.disabled}
                    onClick={() => {
                      if (!branch.disabled) {
                        onSelect(branch);
                        setIsOpen(false);
                      }
                    }}
                    className={`w-full text-left py-1 text-[10px] transition-colors ${
                      branch.disabled
                        ? 'text-gray-300 dark:text-gray-600 cursor-default'
                        : isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'
                    }`}
                    style={{ paddingLeft: `${12 + depth * 12}px`, paddingRight: '12px' }}
                  >
                    <span
                      className={
                        branch.isActive && branch.disabled
                          ? 'text-green-400/60 dark:text-green-500/60'
                          : branch.isActive && !branch.disabled
                            ? 'text-green-500 dark:text-green-400 font-medium'
                            : ''
                      }
                    >
                      {branchLabel} ({branch.messageCount})
                      {branch.isActive && !branch.disabled ? ' ✦' : ''}
                      {branch.disabled ? ' →' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const BranchSelector = React.memo(BranchSelectorInner);
