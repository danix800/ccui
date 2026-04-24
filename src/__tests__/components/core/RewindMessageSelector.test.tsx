import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import RewindMessageSelector from '@/components/RewindMessageSelector';

const mkMsg = (role: string, content: string, sourceId?: string) => ({
  role,
  content,
  sourceId,
  timestamp: new Date().toISOString(),
});

describe('RewindMessageSelector', () => {
  const onSelect = vi.fn();
  const onCancel = vi.fn();

  it('shows "No messages to rewind to." when there are no rewindable turns', () => {
    render(<RewindMessageSelector messages={[]} onSelect={onSelect} onCancel={onCancel} />);
    expect(screen.getByText('No messages to rewind to.')).toBeInTheDocument();
  });

  it('renders Close button in the empty-state modal', () => {
    render(<RewindMessageSelector messages={[]} onSelect={onSelect} onCancel={onCancel} />);
    expect(screen.getByText('Close')).toBeInTheDocument();
  });

  it('calls onCancel when Close is clicked in empty state', () => {
    const cancel = vi.fn();
    render(<RewindMessageSelector messages={[]} onSelect={onSelect} onCancel={cancel} />);
    fireEvent.click(screen.getByText('Close'));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('renders user turn content for rewindable messages', () => {
    const messages = [
      mkMsg('assistant', 'Hello there', 'uuid-001'),
      mkMsg('user', 'Can you help me?'),
    ];
    render(<RewindMessageSelector messages={messages} onSelect={onSelect} onCancel={onCancel} />);
    expect(screen.getByText('Can you help me?')).toBeInTheDocument();
  });

  it('shows "Rewind Conversation" header when there are rewindable turns', () => {
    const messages = [mkMsg('assistant', 'Hello', 'uuid-001'), mkMsg('user', 'Hi there')];
    render(<RewindMessageSelector messages={messages} onSelect={onSelect} onCancel={onCancel} />);
    expect(screen.getByText('Rewind Conversation')).toBeInTheDocument();
  });

  it('calls onSelect with the preceding assistant uuid and message index', () => {
    const select = vi.fn();
    const messages = [mkMsg('assistant', 'A', 'uuid-abc'), mkMsg('user', 'Do this')];
    render(<RewindMessageSelector messages={messages} onSelect={select} onCancel={onCancel} />);
    fireEvent.click(screen.getByText('Do this'));
    expect(select).toHaveBeenCalledWith('uuid-abc', 1);
  });

  it('calls onCancel when Cancel button is clicked', () => {
    const cancel = vi.fn();
    const messages = [mkMsg('assistant', 'A', 'uuid-abc'), mkMsg('user', 'Do this')];
    render(<RewindMessageSelector messages={messages} onSelect={onSelect} onCancel={cancel} />);
    fireEvent.click(screen.getByText('Cancel'));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('calls onCancel when backdrop overlay is clicked', () => {
    const cancel = vi.fn();
    const messages = [mkMsg('assistant', 'A', 'uuid-abc'), mkMsg('user', 'Do this')];
    render(<RewindMessageSelector messages={messages} onSelect={onSelect} onCancel={cancel} />);
    // Click the backdrop (first fixed div, before the dialog)
    const backdrops = document.querySelectorAll('.fixed.inset-0.bg-black');
    fireEvent.click(backdrops[0]);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('skips user turns that have no preceding assistant uuid', () => {
    // A user message at index 0 with no preceding assistant has no uuid – should NOT appear
    const messages = [mkMsg('user', 'First message with no assistant before it')];
    render(<RewindMessageSelector messages={messages} onSelect={onSelect} onCancel={onCancel} />);
    expect(screen.getByText('No messages to rewind to.')).toBeInTheDocument();
  });
});
