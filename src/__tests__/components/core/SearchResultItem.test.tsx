import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SearchResultItem from '@/components/SearchResultItem';

import type { SearchResult } from '@/components/GlobalSearch';

const baseResult: SearchResult = {
  session_id: 'sess-abc-12345678',
  app_session_id: 'app-abc-def',
  message_id: 'msg-001',
  project_path: '/home/user/project',
  role: 'user',
  snippet: 'Hello world test snippet',
  created_at: new Date().toISOString(),
};

describe('SearchResultItem', () => {
  it('renders without crashing', () => {
    render(<SearchResultItem result={baseResult} />);
  });

  it('displays the project path', () => {
    render(<SearchResultItem result={baseResult} />);
    expect(screen.getByText(/\/home\/user\/project/)).toBeInTheDocument();
  });

  it('renders "User" label for user role', () => {
    render(<SearchResultItem result={baseResult} />);
    expect(screen.getByText('User')).toBeInTheDocument();
  });

  it('renders "Assistant" label for assistant role', () => {
    render(<SearchResultItem result={{ ...baseResult, role: 'assistant' }} />);
    expect(screen.getByText('Assistant')).toBeInTheDocument();
  });

  it('shows the snippet content', () => {
    render(<SearchResultItem result={baseResult} />);
    expect(screen.getByText(/Hello world test snippet/)).toBeInTheDocument();
  });

  it('calls onClick when the item is clicked', () => {
    const onClick = vi.fn();
    render(<SearchResultItem result={baseResult} onClick={onClick} />);
    fireEvent.click(screen.getByText('User').closest('div')!.parentElement!);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('shows a truncated session id', () => {
    render(<SearchResultItem result={baseResult} />);
    // Shows first 8 chars of session_id
    expect(screen.getByText(/sess-abc.../)).toBeInTheDocument();
  });

  it('shows "just now" for very recent messages', () => {
    render(<SearchResultItem result={baseResult} />);
    expect(screen.getByText('just now')).toBeInTheDocument();
  });

  it('shows minutes ago for older messages', () => {
    const past = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    render(<SearchResultItem result={{ ...baseResult, created_at: past }} />);
    expect(screen.getByText('5m ago')).toBeInTheDocument();
  });

  it('cleans HTML entities in snippet via dangerouslySetInnerHTML', () => {
    const { container } = render(
      <SearchResultItem result={{ ...baseResult, snippet: '&lt;tag&gt;' }} />
    );
    // dangerouslySetInnerHTML converts entities; the div contains the rendered HTML
    const snippetDiv = container.querySelector('.line-clamp-2');
    expect(snippetDiv?.innerHTML).toContain('<tag>');
  });
});
