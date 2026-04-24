import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import DeleteAllSessionsConfirmationModal from '@/components/sidebar/DeleteAllSessionsConfirmationModal';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts?.count !== undefined) return `${opts.count} sessions`;
      return key;
    },
  }),
}));

const mockProject = {
  name: 'my-project',
  displayName: 'My Project',
  path: '/path/to/project',
};

describe('DeleteAllSessionsConfirmationModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when deleteAllSessionsConfirmation is null', () => {
    const { container } = render(
      <DeleteAllSessionsConfirmationModal deleteAllSessionsConfirmation={null} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when deleteAllSessionsConfirmation is undefined', () => {
    const { container } = render(<DeleteAllSessionsConfirmationModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the modal when deleteAllSessionsConfirmation is provided', () => {
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 3 }}
      />
    );
    expect(screen.getByText('deleteConfirmation.deleteAllSessions')).toBeInTheDocument();
  });

  it('shows project display name in modal', () => {
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 2 }}
      />
    );
    expect(screen.getByText('My Project')).toBeInTheDocument();
  });

  it('falls back to project name when displayName is missing', () => {
    const projectWithoutDisplay = { name: 'raw-name', path: '/p' };
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{
          project: projectWithoutDisplay as never,
          sessionCount: 0,
        }}
      />
    );
    expect(screen.getByText('raw-name')).toBeInTheDocument();
  });

  it('shows session count warning when sessionCount > 0', () => {
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 5 }}
      />
    );
    expect(screen.getByText('5 sessions')).toBeInTheDocument();
  });

  it('hides session count warning when sessionCount is 0', () => {
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 0 }}
      />
    );
    expect(screen.queryByText('0 sessions')).not.toBeInTheDocument();
  });

  it('calls onCancel when cancel button is clicked', () => {
    const onCancel = vi.fn();
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 1 }}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText('actions.cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('calls onConfirm when delete button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={{ project: mockProject as never, sessionCount: 1 }}
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByText('actions.delete'));
    expect(onConfirm).toHaveBeenCalled();
  });
});
