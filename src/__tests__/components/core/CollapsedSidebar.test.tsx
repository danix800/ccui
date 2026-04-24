import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CollapsedSidebar from '@/components/CollapsedSidebar';

describe('CollapsedSidebar', () => {
  it('renders the expand button', () => {
    render(<CollapsedSidebar onExpandSidebar={vi.fn()} onShowSettings={vi.fn()} />);
    expect(screen.getByLabelText('Show sidebar')).toBeInTheDocument();
  });

  it('renders the settings button', () => {
    render(<CollapsedSidebar onExpandSidebar={vi.fn()} onShowSettings={vi.fn()} />);
    expect(screen.getByLabelText('Settings')).toBeInTheDocument();
  });

  it('calls onExpandSidebar when expand button is clicked', () => {
    const onExpand = vi.fn();
    render(<CollapsedSidebar onExpandSidebar={onExpand} onShowSettings={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Show sidebar'));
    expect(onExpand).toHaveBeenCalledOnce();
  });

  it('calls onShowSettings when settings button is clicked', () => {
    const onSettings = vi.fn();
    render(<CollapsedSidebar onExpandSidebar={vi.fn()} onShowSettings={onSettings} />);
    fireEvent.click(screen.getByLabelText('Settings'));
    expect(onSettings).toHaveBeenCalledOnce();
  });
});
