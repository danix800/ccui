import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import OverwriteConfirmModal from '@/components/OverwriteConfirmModal';

describe('OverwriteConfirmModal', () => {
  it('renders nothing when show is false', () => {
    const { container } = render(<OverwriteConfirmModal show={false} fileName="test.txt" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal when show is true', () => {
    render(<OverwriteConfirmModal show={true} fileName="test.txt" />);
    expect(screen.getByText('File Already Exists')).toBeInTheDocument();
  });

  it('shows file name in the message with .txt extension', () => {
    render(<OverwriteConfirmModal show={true} fileName="my-file.txt" />);
    expect(screen.getByText(/my-file\.txt/)).toBeInTheDocument();
  });

  it('adds .txt extension when fileName has no extension', () => {
    render(<OverwriteConfirmModal show={true} fileName="my-file" />);
    expect(screen.getByText(/my-file\.txt/)).toBeInTheDocument();
  });

  it('renders Cancel button', () => {
    render(<OverwriteConfirmModal show={true} fileName="test.txt" />);
    expect(screen.getByText('Cancel')).toBeInTheDocument();
  });

  it('renders Overwrite button', () => {
    render(<OverwriteConfirmModal show={true} fileName="test.txt" />);
    expect(screen.getByText('Overwrite')).toBeInTheDocument();
  });

  it('calls onCancel when Cancel is clicked', () => {
    const onCancel = vi.fn();
    render(<OverwriteConfirmModal show={true} fileName="test.txt" onCancel={onCancel} />);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('calls onConfirm when Overwrite is clicked', () => {
    const onConfirm = vi.fn();
    render(<OverwriteConfirmModal show={true} fileName="test.txt" onConfirm={onConfirm} />);
    fireEvent.click(screen.getByText('Overwrite'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('calls onCancel when backdrop is clicked', () => {
    const onCancel = vi.fn();
    render(<OverwriteConfirmModal show={true} fileName="test.txt" onCancel={onCancel} />);
    const backdrop = document.querySelector('.fixed.inset-0.bg-black') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onCancel).toHaveBeenCalled();
  });

  it('shows .md extension when fileName ends with .md', () => {
    render(<OverwriteConfirmModal show={true} fileName="prd.md" />);
    expect(screen.getByText(/prd\.md/)).toBeInTheDocument();
  });
});
