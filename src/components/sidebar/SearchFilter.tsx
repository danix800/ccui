import { Search, X } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '@/components/ui/input';

import type { ProviderFilter } from '@/hooks/useSidebar';

const PROVIDER_OPTIONS: { value: ProviderFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'claude', label: 'Claude' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'Opencode' },
];

interface SearchFilterProps {
  onSearchChange: (value: string) => void;
  searchFilter: string;
  providerFilter: ProviderFilter;
  onProviderFilterChange: (value: ProviderFilter) => void;
}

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
        <select
          value={providerFilter}
          onChange={(e) => onProviderFilterChange(e.target.value as ProviderFilter)}
          className="h-8 w-24 shrink-0 text-xs rounded-md bg-muted/50 border-0 px-2 text-foreground focus:ring-1 focus:ring-primary/20 focus:bg-background outline-none cursor-pointer"
        >
          {PROVIDER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};

export default SearchFilter;
