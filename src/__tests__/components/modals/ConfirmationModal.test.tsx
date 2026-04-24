import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ConfirmationModal from '@/components/ConfirmationModal';

describe('ConfirmationModal', () => {
  it('renders nothing when confirmAction is null', () => {
    const { container } = render(<ConfirmationModal confirmAction={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when confirmAction is undefined', () => {
    const { container } = render(<ConfirmationModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders "Discard Changes" title for discard type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'discard', message: 'Are you sure?' }} />);
    expect(screen.getByText('Discard Changes')).toBeInTheDocument();
  });

  it('renders "Delete File" title for delete type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'delete', message: 'Delete this file?' }} />);
    expect(screen.getByText('Delete File')).toBeInTheDocument();
  });

  it('renders "Confirm Commit" title for commit type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'commit', message: 'Commit changes?' }} />);
    expect(screen.getByText('Confirm Commit')).toBeInTheDocument();
  });

  it('renders "Confirm Pull" title for pull type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'pull', message: 'Pull changes?' }} />);
    expect(screen.getByText('Confirm Pull')).toBeInTheDocument();
  });

  it('renders "Publish Branch" title for publish type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'publish', message: 'Publish branch?' }} />);
    expect(screen.getByText('Publish Branch')).toBeInTheDocument();
  });

  it('renders "Confirm Push" title for push type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'push', message: 'Push changes?' }} />);
    expect(screen.getByText('Confirm Push')).toBeInTheDocument();
  });

  it('renders "Confirm Action" for unknown type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'unknown', message: 'Do this?' }} />);
    expect(screen.getByText('Confirm Action')).toBeInTheDocument();
  });

  it('shows the message text', () => {
    render(
      <ConfirmationModal
        confirmAction={{ type: 'discard', message: 'All changes will be lost!' }}
      />
    );
    expect(screen.getByText('All changes will be lost!')).toBeInTheDocument();
  });

  it('renders Cancel button', () => {
    render(<ConfirmationModal confirmAction={{ type: 'discard', message: 'msg' }} />);
    expect(screen.getByText('Cancel')).toBeInTheDocument();
  });

  it('calls onCancel when Cancel is clicked', () => {
    const onCancel = vi.fn();
    render(
      <ConfirmationModal confirmAction={{ type: 'discard', message: 'msg' }} onCancel={onCancel} />
    );
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('calls onConfirm when confirm button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmationModal
        confirmAction={{ type: 'discard', message: 'msg' }}
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByText('Discard'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('calls onCancel when backdrop is clicked', () => {
    const onCancel = vi.fn();
    render(
      <ConfirmationModal confirmAction={{ type: 'commit', message: 'msg' }} onCancel={onCancel} />
    );
    // Click the backdrop overlay
    const backdrop = document.querySelector('.fixed.inset-0.bg-black') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onCancel).toHaveBeenCalled();
  });

  it('renders "Discard" button text for discard type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'discard', message: 'msg' }} />);
    expect(screen.getByText('Discard')).toBeInTheDocument();
  });

  it('renders "Delete" button text for delete type', () => {
    render(<ConfirmationModal confirmAction={{ type: 'delete', message: 'msg' }} />);
    expect(screen.getByText('Delete')).toBeInTheDocument();
  });
});
