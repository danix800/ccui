import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionDeleteConfirmationModal from '@/components/sidebar/SessionDeleteConfirmationModal';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('SessionDeleteConfirmationModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when sessionDeleteConfirmation is null', () => {
    const { container } = render(
      <SessionDeleteConfirmationModal sessionDeleteConfirmation={null} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when sessionDeleteConfirmation is undefined', () => {
    const { container } = render(<SessionDeleteConfirmationModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the modal when sessionDeleteConfirmation is provided', () => {
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'my-proj',
          sessionId: 'sess-1',
          sessionTitle: 'My Session',
          provider: 'claude',
        }}
      />
    );
    expect(screen.getByText('deleteConfirmation.deleteSession')).toBeInTheDocument();
    expect(screen.getByText('My Session')).toBeInTheDocument();
  });

  it('renders unnamed session fallback when sessionTitle is empty', () => {
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'my-proj',
          sessionId: 'sess-1',
          sessionTitle: '',
          provider: 'claude',
        }}
      />
    );
    expect(screen.getByText('sessions.unnamed')).toBeInTheDocument();
  });

  it('calls onCancel when cancel button is clicked', () => {
    const onCancel = vi.fn();
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText('actions.cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('calls onConfirm when delete button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByText('actions.delete'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('renders via portal into document.body', () => {
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
      />
    );
    const overlay = document.body.querySelector('.fixed.inset-0');
    expect(overlay).toBeInTheDocument();
  });

  it('shows cannot undo warning', () => {
    render(
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
      />
    );
    expect(screen.getByText('deleteConfirmation.cannotUndo')).toBeInTheDocument();
  });
});
