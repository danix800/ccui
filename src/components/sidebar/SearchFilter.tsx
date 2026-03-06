import { Search, X } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '@/components/ui/input';

interface SearchFilterProps {
  onSearchChange: (value: string) => void;
  searchFilter: string;
}

const SearchFilter: React.FC<SearchFilterProps> = ({ searchFilter, onSearchChange }) => {
  const { t } = useTranslation('sidebar');

  return (
    <div className="px-3 md:px-4 py-2 border-b border-border">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          type="text"
          placeholder={t('projects.searchPlaceholder')}
          value={searchFilter}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onSearchChange(e.target.value)}
          className="pl-9 h-9 text-sm bg-muted/50 border-0 focus:bg-background focus:ring-1 focus:ring-primary/20"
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
    </div>
  );
};

export default SearchFilter;
