import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import DeleteConfirmationModal from '@/components/sidebar/DeleteConfirmationModal';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts?.count !== undefined) return `${opts.count} sessions`;
      return key;
    },
  }),
}));

const mockProject = {
  name: 'test-project',
  displayName: 'Test Project',
  path: '/path/to/test',
};

describe('DeleteConfirmationModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when deleteConfirmation is null', () => {
    const { container } = render(<DeleteConfirmationModal deleteConfirmation={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when deleteConfirmation is undefined', () => {
    const { container } = render(<DeleteConfirmationModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal when deleteConfirmation is provided', () => {
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
      />
    );
    expect(screen.getByText('deleteConfirmation.deleteProject')).toBeInTheDocument();
  });

  it('shows project displayName', () => {
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
      />
    );
    expect(screen.getByText('Test Project')).toBeInTheDocument();
  });

  it('falls back to project.name when displayName is missing', () => {
    const projectNoDisplay = { name: 'raw-name', path: '/p' };
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: projectNoDisplay as never, sessionCount: 0 }}
      />
    );
    expect(screen.getByText('raw-name')).toBeInTheDocument();
  });

  it('shows session count section when sessionCount > 0', () => {
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 4 }}
      />
    );
    expect(screen.getByText('4 sessions')).toBeInTheDocument();
  });

  it('hides session count section when sessionCount is 0', () => {
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
      />
    );
    expect(screen.queryByText('0 sessions')).not.toBeInTheDocument();
  });

  it('calls onCancel when cancel button is clicked', () => {
    const onCancel = vi.fn();
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText('actions.cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('calls onConfirm when delete button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByText('actions.delete'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('renders via portal into document.body', () => {
    render(
      <DeleteConfirmationModal
        deleteConfirmation={{ project: mockProject as never, sessionCount: 0 }}
      />
    );
    const overlay = document.body.querySelector('.fixed.inset-0');
    expect(overlay).toBeInTheDocument();
  });
});
