import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SidebarModals from '@/components/sidebar/SidebarModals';

vi.mock('@/components/ProjectCreationWizard', () => ({
  default: ({ onClose }: { onClose?: () => void }) => (
    <div data-testid="project-wizard">
      <button onClick={onClose}>Close Wizard</button>
    </div>
  ),
}));

vi.mock('@/components/sidebar/CopyToast', () => ({
  default: ({ copyToast }: { copyToast?: { message: string } | null }) =>
    copyToast ? <div data-testid="copy-toast">{copyToast.message}</div> : null,
}));

vi.mock('@/components/sidebar/DeleteAllSessionsConfirmationModal', () => ({
  default: ({
    deleteAllSessionsConfirmation,
    onCancel,
    onConfirm,
  }: {
    deleteAllSessionsConfirmation?: unknown;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) =>
    deleteAllSessionsConfirmation ? (
      <div data-testid="delete-all-modal">
        <button onClick={onCancel}>Cancel All</button>
        <button onClick={onConfirm}>Confirm All</button>
      </div>
    ) : null,
}));

vi.mock('@/components/sidebar/DeleteConfirmationModal', () => ({
  default: ({
    deleteConfirmation,
    onCancel,
    onConfirm,
  }: {
    deleteConfirmation?: unknown;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) =>
    deleteConfirmation ? (
      <div data-testid="delete-modal">
        <button onClick={onCancel}>Cancel Delete</button>
        <button onClick={onConfirm}>Confirm Delete</button>
      </div>
    ) : null,
}));

vi.mock('@/components/sidebar/ProjectContextMenu', () => ({
  default: ({ contextMenu }: { contextMenu?: unknown }) =>
    contextMenu ? <div data-testid="context-menu" /> : null,
}));

vi.mock('@/components/sidebar/SessionDeleteConfirmationModal', () => ({
  default: ({
    sessionDeleteConfirmation,
    onCancel,
    onConfirm,
  }: {
    sessionDeleteConfirmation?: unknown;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) =>
    sessionDeleteConfirmation ? (
      <div data-testid="session-delete-modal">
        <button onClick={onCancel}>Cancel Session</button>
        <button onClick={onConfirm}>Confirm Session</button>
      </div>
    ) : null,
}));

describe('SidebarModals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when no modals are active', () => {
    const { container } = render(<SidebarModals />);
    // All child modals hidden
    expect(screen.queryByTestId('project-wizard')).not.toBeInTheDocument();
    expect(screen.queryByTestId('delete-modal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('context-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('copy-toast')).not.toBeInTheDocument();
    expect(screen.queryByTestId('session-delete-modal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('delete-all-modal')).not.toBeInTheDocument();
    expect(container).toBeDefined();
  });

  it('renders ProjectCreationWizard when showNewProject is true', () => {
    render(<SidebarModals showNewProject={true} />);
    expect(screen.getByTestId('project-wizard')).toBeInTheDocument();
  });

  it('does not render ProjectCreationWizard when showNewProject is false', () => {
    render(<SidebarModals showNewProject={false} />);
    expect(screen.queryByTestId('project-wizard')).not.toBeInTheDocument();
  });

  it('calls onCloseNewProject when wizard close button is clicked', () => {
    const onCloseNewProject = vi.fn();
    render(<SidebarModals showNewProject={true} onCloseNewProject={onCloseNewProject} />);
    fireEvent.click(screen.getByText('Close Wizard'));
    expect(onCloseNewProject).toHaveBeenCalled();
  });

  it('renders DeleteConfirmationModal when deleteConfirmation is set', () => {
    render(<SidebarModals deleteConfirmation={{ project: {}, sessionCount: 0 } as never} />);
    expect(screen.getByTestId('delete-modal')).toBeInTheDocument();
  });

  it('calls onCancelDeleteProject when cancel is clicked in delete modal', () => {
    const onCancelDeleteProject = vi.fn();
    render(
      <SidebarModals
        deleteConfirmation={{ project: {}, sessionCount: 0 } as never}
        onCancelDeleteProject={onCancelDeleteProject}
      />
    );
    fireEvent.click(screen.getByText('Cancel Delete'));
    expect(onCancelDeleteProject).toHaveBeenCalled();
  });

  it('calls onConfirmDeleteProject when confirm is clicked in delete modal', () => {
    const onConfirmDeleteProject = vi.fn();
    render(
      <SidebarModals
        deleteConfirmation={{ project: {}, sessionCount: 0 } as never}
        onConfirmDeleteProject={onConfirmDeleteProject}
      />
    );
    fireEvent.click(screen.getByText('Confirm Delete'));
    expect(onConfirmDeleteProject).toHaveBeenCalled();
  });

  it('renders CopyToast when copyToast is set', () => {
    render(<SidebarModals copyToast={{ message: 'Copied!' }} />);
    expect(screen.getByTestId('copy-toast')).toHaveTextContent('Copied!');
  });

  it('renders SessionDeleteConfirmationModal when sessionDeleteConfirmation is set', () => {
    render(
      <SidebarModals
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
      />
    );
    expect(screen.getByTestId('session-delete-modal')).toBeInTheDocument();
  });

  it('calls onCancelDeleteSession when cancel is clicked in session delete modal', () => {
    const onCancelDeleteSession = vi.fn();
    render(
      <SidebarModals
        sessionDeleteConfirmation={{
          projectName: 'proj',
          sessionId: 's1',
          sessionTitle: 'Session',
          provider: 'claude',
        }}
        onCancelDeleteSession={onCancelDeleteSession}
      />
    );
    fireEvent.click(screen.getByText('Cancel Session'));
    expect(onCancelDeleteSession).toHaveBeenCalled();
  });

  it('renders DeleteAllSessionsConfirmationModal when deleteAllSessionsConfirmation is set', () => {
    render(
      <SidebarModals deleteAllSessionsConfirmation={{ project: {}, sessionCount: 5 } as never} />
    );
    expect(screen.getByTestId('delete-all-modal')).toBeInTheDocument();
  });

  it('renders ProjectContextMenu when contextMenu is set', () => {
    render(<SidebarModals contextMenu={{ project: {}, x: 0, y: 0 } as never} />);
    expect(screen.getByTestId('context-menu')).toBeInTheDocument();
  });
});
