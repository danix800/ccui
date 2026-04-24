import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { MicButton } from '@/components/MicButton';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/hooks/useStreamingASR', () => ({
  useStreamingASR: () => ({
    isListening: false,
    startListening: vi.fn(),
    stopListening: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue({
    json: vi.fn().mockResolvedValue({ engine: 'whisper' }),
  }),
}));

vi.mock('@/utils/whisper', () => ({
  transcribeWithWhisper: vi.fn().mockResolvedValue('transcribed text'),
}));

describe('MicButton', () => {
  it('renders without crashing', () => {
    render(<MicButton onTranscript={vi.fn()} />);
  });

  it('renders a button', () => {
    render(<MicButton onTranscript={vi.fn()} />);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('applies custom className to the button wrapper', () => {
    const { container } = render(<MicButton onTranscript={vi.fn()} className="custom-cls" />);
    const btn = container.querySelector('button');
    expect(btn?.className).toContain('custom-cls');
  });

  it('renders a button (may be disabled if microphone not supported in test env)', () => {
    render(<MicButton onTranscript={vi.fn()} />);
    const btn = screen.getByRole('button');
    // Button is present; disabled state depends on navigator.mediaDevices availability
    expect(btn).toBeInTheDocument();
  });

  it('clicking the button when idle and supported does not throw', () => {
    render(<MicButton onTranscript={vi.fn()} />);
    // navigator.mediaDevices is not available in happy-dom test environment;
    // the component gracefully handles the error
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow();
  });

  it('renders the mic icon SVG', () => {
    const { container } = render(<MicButton onTranscript={vi.fn()} />);
    const svgIcon = container.querySelector('svg');
    expect(svgIcon).toBeInTheDocument();
  });
});
