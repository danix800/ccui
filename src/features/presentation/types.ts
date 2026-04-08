// src/features/presentation/types.ts
import type { AppChatMessage } from '@/types/ui-message';

export type FilterLevel = 'all' | 'smart' | 'conversation';

export type FontSize = 'normal' | 'large' | 'xlarge';

export interface PresentationState {
  filterLevel: FilterLevel;
  fontSize: FontSize;
}

export interface FilteredMessage {
  message: AppChatMessage;
  /** Whether this tool-use message should render collapsed (summary only) */
  collapsed: boolean;
  /** One-line summary for collapsed tool calls */
  summary: string;
}
