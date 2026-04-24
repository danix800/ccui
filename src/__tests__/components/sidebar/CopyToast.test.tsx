import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import CopyToast from '@/components/sidebar/CopyToast';

describe('CopyToast', () => {
  it('renders nothing when copyToast is null', () => {
    const { container } = render(<CopyToast copyToast={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when copyToast is undefined', () => {
    const { container } = render(<CopyToast />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the toast message when copyToast is provided', () => {
    render(<CopyToast copyToast={{ message: 'Copied!' }} />);
    expect(screen.getByText('Copied!')).toBeInTheDocument();
  });

  it('renders via a portal into document.body', () => {
    render(<CopyToast copyToast={{ message: 'Copied to clipboard' }} />);
    const toast = document.body.querySelector('.fixed');
    expect(toast).toBeInTheDocument();
    expect(toast?.textContent).toBe('Copied to clipboard');
  });

  it('renders different messages correctly', () => {
    const { rerender } = render(<CopyToast copyToast={{ message: 'First message' }} />);
    expect(screen.getByText('First message')).toBeInTheDocument();
    rerender(<CopyToast copyToast={{ message: 'Second message' }} />);
    expect(screen.getByText('Second message')).toBeInTheDocument();
  });
});
