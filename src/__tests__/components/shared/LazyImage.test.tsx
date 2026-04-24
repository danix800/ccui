import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import LazyImage from '@/components/shared/LazyImage';
import { authenticatedFetch } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@shared/utils/project-name', () => ({
  pathToProjectName: (path: string) => path.replace(/\//g, '-').replace(/^-/, ''),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

const mockFetch = authenticatedFetch as ReturnType<typeof vi.fn>;

describe('LazyImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Mock URL.createObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
  });

  it('shows loading state initially when imagePath and projectName provided', () => {
    mockFetch.mockReturnValue(new Promise(() => {})); // never resolves
    const { container } = render(
      <LazyImage imagePath="/path/to/image.png" projectName="myproject" />
    );
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders image after successful fetch', async () => {
    const mockBlob = new Blob([''], { type: 'image/png' });
    mockFetch.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(mockBlob),
    });

    render(<LazyImage imagePath="/path/to/image.png" projectName="myproject" alt="Test image" />);

    await waitFor(() => {
      expect(screen.getByAltText('Test image')).toBeInTheDocument();
    });
  });

  it('shows error state when fetch fails', async () => {
    mockFetch.mockResolvedValue({ ok: false });

    render(<LazyImage imagePath="/path/to/image.png" projectName="myproject" />);

    await waitFor(() => {
      expect(screen.getByText('Image unavailable')).toBeInTheDocument();
    });
  });

  it('shows error state when fetch throws', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));

    render(<LazyImage imagePath="/path/to/image.png" projectName="myproject" />);

    await waitFor(() => {
      expect(screen.getByText('Image unavailable')).toBeInTheDocument();
    });
  });

  it('does not fetch when imagePath or projectName is missing', () => {
    render(<LazyImage imagePath="" projectName="myproject" />);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('uses default alt text "Image"', async () => {
    const mockBlob = new Blob([''], { type: 'image/png' });
    mockFetch.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(mockBlob),
    });

    render(<LazyImage imagePath="/path/to/image.png" projectName="myproject" />);

    await waitFor(() => {
      expect(screen.getByAltText('Image')).toBeInTheDocument();
    });
  });

  it('calls onPreviewImage when image is clicked', async () => {
    const mockBlob = new Blob([''], { type: 'image/png' });
    mockFetch.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(mockBlob),
    });
    const onPreviewImage = vi.fn();

    render(
      <LazyImage
        imagePath="/path/to/image.png"
        projectName="myproject"
        alt="clickable"
        onPreviewImage={onPreviewImage}
      />
    );

    await waitFor(() => {
      expect(screen.getByAltText('clickable')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByAltText('clickable'));
    expect(onPreviewImage).toHaveBeenCalledWith({ src: 'blob:mock-url', alt: 'clickable' });
  });

  it('applies custom className to the image', async () => {
    const mockBlob = new Blob([''], { type: 'image/png' });
    mockFetch.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(mockBlob),
    });

    const { container } = render(
      <LazyImage
        imagePath="/path/to/image.png"
        projectName="myproject"
        className="my-custom-class"
      />
    );

    await waitFor(() => {
      expect(container.querySelector('.my-custom-class')).toBeInTheDocument();
    });
  });
});
