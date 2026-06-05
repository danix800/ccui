// src/__tests__/regressions/hub-ViewSegment.test.tsx
//
// S5b Task 4.5 — ViewSegment: segmented control for view selection
// (today / week / all). Per spec §11.4 decision 15: 3 segments,
// keyboard-accessible, fires onChange with the selected value.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ViewSegment from '@/components/hub/ViewSegment';

describe('regression: ViewSegment', () => {
  it('renders three segments: today / week / all', () => {
    render(<ViewSegment value="today" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /today/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /week/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^all$/i })).toBeInTheDocument();
  });

  it('marks the active segment with aria-pressed=true', () => {
    render(<ViewSegment value="week" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /today/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /week/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^all$/i })).toHaveAttribute('aria-pressed', 'false');
  });

  it('fires onChange with the clicked value', () => {
    const onChange = vi.fn();
    render(<ViewSegment value="today" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /week/i }));
    expect(onChange).toHaveBeenCalledWith('week');
    fireEvent.click(screen.getByRole('button', { name: /^all$/i }));
    expect(onChange).toHaveBeenCalledWith('all');
  });

  it('does NOT fire onChange when the already-active segment is clicked', () => {
    const onChange = vi.fn();
    render(<ViewSegment value="today" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /today/i }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
