import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import EmptyStates from '@/components/sidebar/EmptyStates';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('EmptyStates', () => {
  it('renders nothing when type is not provided', () => {
    const { container } = render(<EmptyStates />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing for an unknown type', () => {
    const { container } = render(<EmptyStates type="unknown" />);
    expect(container.firstChild).toBeNull();
  });

  describe('no-projects state', () => {
    it('renders no-projects content', () => {
      render(<EmptyStates type="no-projects" />);
      expect(screen.getByText('projects.noProjects')).toBeInTheDocument();
      expect(screen.getByText('projects.runClaudeCli')).toBeInTheDocument();
    });

    it('renders a folder icon container', () => {
      const { container } = render(<EmptyStates type="no-projects" />);
      expect(container.querySelector('.text-center')).toBeInTheDocument();
    });
  });

  describe('no-matching state', () => {
    it('renders no-matching content', () => {
      render(<EmptyStates type="no-matching" />);
      expect(screen.getByText('projects.noMatchingProjects')).toBeInTheDocument();
      expect(screen.getByText('projects.tryDifferentSearch')).toBeInTheDocument();
    });

    it('renders a search icon container', () => {
      const { container } = render(<EmptyStates type="no-matching" />);
      expect(container.querySelector('.text-center')).toBeInTheDocument();
    });
  });

  it('renders different content for different types', () => {
    const { rerender } = render(<EmptyStates type="no-projects" />);
    expect(screen.getByText('projects.noProjects')).toBeInTheDocument();

    rerender(<EmptyStates type="no-matching" />);
    expect(screen.getByText('projects.noMatchingProjects')).toBeInTheDocument();
  });
});
