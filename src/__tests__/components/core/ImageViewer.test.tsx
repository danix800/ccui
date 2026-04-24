import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ImageViewer from '@/components/ImageViewer';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue({
    ok: true,
    blob: vi.fn().mockResolvedValue(new Blob([''], { type: 'image/png' })),
  }),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));

vi.mock('@shared/utils/project-name', () => ({
  pathToProjectName: (path: string) => path.split('/').pop() || path,
}));

describe('ImageViewer', () => {
  it('renders a modal wrapper even when no file is provided', () => {
    const { container } = render(<ImageViewer />);
    // ImageViewer always renders the modal container
    expect(container.firstChild).not.toBeNull();
  });

  it('renders no file name when file is absent', () => {
    render(<ImageViewer />);
    // h3 with filename should be empty
    const heading = document.querySelector('h3');
    expect(heading?.textContent?.trim()).toBe('');
  });

  it('renders the viewer with the file name when provided', () => {
    render(
      <ImageViewer
        file={{
          name: 'photo.png',
          path: '/images/photo.png',
          projectName: 'project',
          src: 'data:image/png;base64,abc',
        }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('photo.png')).toBeInTheDocument();
  });

  it('renders a close button', () => {
    render(
      <ImageViewer
        file={{
          name: 'photo.png',
          path: '/images/photo.png',
          projectName: 'project',
          src: 'data:image/png;base64,abc',
        }}
        onClose={vi.fn()}
      />
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(0);
  });

  it('renders navigation arrows when multiple images exist', () => {
    render(
      <ImageViewer
        file={{
          name: 'photo.png',
          path: '/images/photo.png',
          projectName: 'project',
          src: 'data:image/png;base64,abc',
        }}
        onClose={vi.fn()}
        onNavigate={vi.fn()}
        currentIndex={1}
        totalImages={3}
      />
    );
    const buttons = screen.getAllByRole('button');
    // close + prev + next = at least 3
    expect(buttons.length).toBeGreaterThanOrEqual(3);
  });

  it('renders the image count label when totalImages > 1 and onNavigate is provided', () => {
    render(
      <ImageViewer
        file={{
          name: 'photo.png',
          path: '/images/photo.png',
          projectName: 'project',
          src: 'data:image/png;base64,abc',
        }}
        onClose={vi.fn()}
        onNavigate={vi.fn()}
        currentIndex={1}
        totalImages={3}
      />
    );
    // Shows "(2 / 3)"
    expect(screen.getByText('(2 / 3)')).toBeInTheDocument();
  });

  it('renders the file name', () => {
    render(
      <ImageViewer
        file={{
          name: 'photo.png',
          path: '/images/photo.png',
          projectName: 'project',
          src: 'data:image/png;base64,abc',
        }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('photo.png')).toBeInTheDocument();
  });
});
