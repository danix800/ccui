import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { FileTreeRenderers } from '@/components/FileTree/FileTreeRenderers';

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    onContextMenu,
    style,
    className,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    onContextMenu?: (e: React.MouseEvent) => void;
    style?: React.CSSProperties;
    className?: string;
  }) => (
    <button onClick={onClick} onContextMenu={onContextMenu} style={style} className={className}>
      {children}
    </button>
  ),
}));

vi.mock('@/utils/fileUtils', () => ({
  isImageFile: (name: string) => /\.(png|jpg|jpeg|gif|svg|webp|ico|bmp)$/i.test(name),
  formatFileSize: (size: number) => `${size} B`,
  formatRelativeTime: (_val: unknown, _t: unknown) => '2 days ago',
}));

vi.mock('@/utils/twUtils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [],
};

const fileItems = [
  {
    name: 'index.ts',
    path: '/home/user/project/index.ts',
    type: 'file' as const,
    size: 1024,
    modified: Date.now(),
    permissionsRwx: 'rw-r--r--',
  },
  {
    name: 'src',
    path: '/home/user/project/src',
    type: 'directory' as const,
    children: [
      {
        name: 'app.tsx',
        path: '/home/user/project/src/app.tsx',
        type: 'file' as const,
        size: 512,
        modified: Date.now(),
      },
    ],
  },
];

const makeCallbacks = () => ({
  expandedDirs: new Set<string>(),
  toggleDirectory: vi.fn(),
  setSelectedImage: vi.fn(),
  setSelectedFile: vi.fn(),
});

describe('FileTreeRenderers.renderSimple', () => {
  it('renders file names in simple mode', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderSimple(
      fileItems,
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    expect(getByText('index.ts')).toBeInTheDocument();
    expect(getByText('src')).toBeInTheDocument();
  });

  it('toggles directory on click', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderSimple(
      [fileItems[1]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    fireEvent.click(getByText('src').closest('button')!);
    expect(toggleDirectory).toHaveBeenCalledWith('/home/user/project/src');
  });

  it('calls setSelectedFile on file click', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderSimple(
      [fileItems[0]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    fireEvent.click(getByText('index.ts').closest('button')!);
    expect(setSelectedFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'index.ts' }));
  });

  it('calls setSelectedImage for image files', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const imageItems = [
      { name: 'logo.png', path: '/home/user/project/logo.png', type: 'file' as const },
    ];
    const nodes = FileTreeRenderers.renderSimple(
      imageItems,
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    fireEvent.click(getByText('logo.png').closest('button')!);
    expect(setSelectedImage).toHaveBeenCalledWith(expect.objectContaining({ name: 'logo.png' }));
  });

  it('renders children when directory is expanded', () => {
    const { toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const expandedDirs = new Set(['/home/user/project/src']);
    const nodes = FileTreeRenderers.renderSimple(
      [fileItems[1]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    expect(getByText('app.tsx')).toBeInTheDocument();
  });

  it('calls onContextMenu handler', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const onContextMenu = vi.fn();
    const nodes = FileTreeRenderers.renderSimple(
      [fileItems[0]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile,
      onContextMenu
    );
    const { getByText } = render(<div>{nodes}</div>);
    fireEvent.contextMenu(getByText('index.ts').closest('button')!);
    expect(onContextMenu).toHaveBeenCalled();
  });
});

describe('FileTreeRenderers.renderDetailed', () => {
  const t = (key: string) => key;

  it('renders file details including size and permissions', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderDetailed(
      [fileItems[0]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile,
      t
    );
    const { getByText } = render(<div>{nodes}</div>);
    expect(getByText('index.ts')).toBeInTheDocument();
    expect(getByText('1024 B')).toBeInTheDocument();
    expect(getByText('rw-r--r--')).toBeInTheDocument();
  });

  it('renders directory with dash for size', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderDetailed(
      [fileItems[1]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile,
      t
    );
    const { getAllByText } = render(<div>{nodes}</div>);
    expect(getAllByText('-').length).toBeGreaterThan(0);
  });
});

describe('FileTreeRenderers.renderCompact', () => {
  it('renders file names in compact mode', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderCompact(
      fileItems,
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    expect(getByText('index.ts')).toBeInTheDocument();
    expect(getByText('src')).toBeInTheDocument();
  });

  it('shows size for files in compact mode', () => {
    const { expandedDirs, toggleDirectory, setSelectedImage, setSelectedFile } = makeCallbacks();
    const nodes = FileTreeRenderers.renderCompact(
      [fileItems[0]],
      0,
      mockProject,
      expandedDirs,
      toggleDirectory,
      setSelectedImage,
      setSelectedFile
    );
    const { getByText } = render(<div>{nodes}</div>);
    expect(getByText('1024 B')).toBeInTheDocument();
  });
});
