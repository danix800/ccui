import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import FileTreeContextMenu from '@/components/FileTree/FileTreeContextMenu';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    renameFile: vi.fn(),
    deleteFile: vi.fn(),
  },
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/my-project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [],
};

const mockContextMenu = {
  item: {
    name: 'test.ts',
    path: '/home/user/my-project/test.ts',
    type: 'file' as const,
  },
  x: 100,
  y: 200,
};

describe('FileTreeContextMenu', () => {
  let onClose: ReturnType<typeof vi.fn<() => void>>;
  let onRefresh: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    onClose = vi.fn<() => void>();
    onRefresh = vi.fn<() => void>();
    vi.clearAllMocks();
    // Mock clipboard
    const clipboardMock = { writeText: vi.fn().mockResolvedValue(undefined) };
    Object.defineProperty(navigator, 'clipboard', {
      value: clipboardMock,
      writable: true,
      configurable: true,
    });
  });

  it('renders nothing when contextMenu is null', () => {
    const { container } = render(
      <FileTreeContextMenu
        contextMenu={null}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders menu items when contextMenu is provided', () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    expect(screen.getByText('Copy Path')).toBeInTheDocument();
    expect(screen.getByText('Copy Relative Path')).toBeInTheDocument();
    expect(screen.getByText('Rename')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
  });

  it('copies absolute path when Copy Path is clicked', async () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Copy Path'));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('/home/user/my-project/test.ts');
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('copies relative path when Copy Relative Path is clicked', async () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Copy Relative Path'));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('test.ts');
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows rename input when Rename is clicked', () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Rename'));
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('cancels rename on Escape key', () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Rename'));
    const input = screen.getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByText('Rename')).toBeInTheDocument();
  });

  it('shows Confirm Delete? on first delete click', () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Delete'));
    expect(screen.getByText('Confirm Delete?')).toBeInTheDocument();
  });

  it('calls deleteFile on second delete click', async () => {
    const { api } = await import('@/utils/api');
    const mockApi = api as unknown as { deleteFile: ReturnType<typeof vi.fn> };
    mockApi.deleteFile.mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({}) });

    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.click(screen.getByText('Delete'));
    fireEvent.click(screen.getByText('Confirm Delete?'));
    await waitFor(() => {
      expect(mockApi.deleteFile).toHaveBeenCalled();
    });
  });

  it('calls onClose when Escape key is pressed globally', () => {
    render(
      <FileTreeContextMenu
        contextMenu={mockContextMenu}
        onClose={onClose}
        selectedProject={mockProject}
        onRefresh={onRefresh}
      />
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
