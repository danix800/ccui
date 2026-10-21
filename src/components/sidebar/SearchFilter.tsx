import { Search, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '@/components/ui/input';

import type { ProviderFilter } from '@/hooks/useSidebar';

const PROVIDER_OPTIONS: { value: ProviderFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'claude', label: 'Claude' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'Opencode' },
  { value: 'dsh', label: 'DeepSeek Harness' },
];

interface SearchFilterProps {
  onSearchChange: (value: string) => void;
  searchFilter: string;
  providerFilter: ProviderFilter;
  onProviderFilterChange: (value: ProviderFilter) => void;
}

const ProviderDropdown: React.FC<{
  value: ProviderFilter;
  onChange: (v: ProviderFilter) => void;
}> = ({ value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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

  const selectedLabel = PROVIDER_OPTIONS.find((o) => o.value === value)?.label ?? value;

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="h-8 px-2 text-xs rounded-md bg-muted/50 text-foreground hover:bg-accent transition-colors flex items-center gap-1 cursor-pointer"
      >
        <span className="truncate max-w-[5rem]">{selectedLabel}</span>
        <span className="text-[8px]">▼</span>
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1 z-20 bg-popover border border-border rounded-md shadow-lg min-w-[8rem] overflow-y-auto">
          {PROVIDER_OPTIONS.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs transition-colors ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-accent text-foreground'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SearchFilter: React.FC<SearchFilterProps> = ({
  searchFilter,
  onSearchChange,
  providerFilter,
  onProviderFilterChange,
}) => {
  const { t } = useTranslation('sidebar');

  return (
    <div className="px-3 md:px-2 py-1 border-b border-border">
      <div className="flex gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={t('projects.searchPlaceholder')}
            value={searchFilter}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onSearchChange(e.target.value)}
            className="pl-9 h-8 text-sm bg-muted/50 border-0 focus:bg-background focus:ring-1 focus:ring-primary/20"
          />
          {searchFilter && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 transform -translate-y-1/2 p-1 hover:bg-accent rounded"
            >
              <X className="w-3 h-3 text-muted-foreground" />
            </button>
          )}
        </div>
        <ProviderDropdown value={providerFilter} onChange={onProviderFilterChange} />
      </div>
    </div>
  );
};

export default SearchFilter;
