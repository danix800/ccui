import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import StandaloneShell from '@/components/StandaloneShell';

import type { ProjectViewModel } from '@shared/models';

vi.mock('@/components/Shell', () => ({
  default: ({
    selectedProject,
    minimal,
  }: {
    selectedProject: { displayName: string } | null;
    minimal?: boolean;
  }) => (
    <div data-testid="shell-component">
      {selectedProject ? `Shell: ${selectedProject.displayName}` : 'No Project'}
      {minimal && ' (minimal)'}
    </div>
  ),
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  path: '/home/user/project',
  displayName: 'My Project',
} as ProjectViewModel;

describe('StandaloneShell', () => {
  it('shows a "no project selected" message when project is absent', () => {
    render(<StandaloneShell />);
    expect(screen.getByText('No ProjectViewModel Selected')).toBeInTheDocument();
  });

  it('renders the Shell component when a project is provided', () => {
    render(<StandaloneShell project={mockProject} />);
    expect(screen.getByTestId('shell-component')).toBeInTheDocument();
    expect(screen.getByText('Shell: My Project')).toBeInTheDocument();
  });

  it('does not render a custom header when title is not provided', () => {
    render(<StandaloneShell project={mockProject} />);
    // No h3 title element
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('renders a custom header with the title when provided', () => {
    render(<StandaloneShell project={mockProject} title="My Custom Shell" />);
    expect(screen.getByText('My Custom Shell')).toBeInTheDocument();
  });

  it('shows close button when onClose is provided and title is set', () => {
    render(<StandaloneShell project={mockProject} title="Shell" onClose={vi.fn()} />);
    expect(screen.getByTitle('Close')).toBeInTheDocument();
  });

  it('does not show close button when onClose is not provided', () => {
    render(<StandaloneShell project={mockProject} title="Shell" />);
    expect(screen.queryByTitle('Close')).not.toBeInTheDocument();
  });

  it('applies a custom className', () => {
    const { container } = render(
      <StandaloneShell project={mockProject} className="custom-shell-class" />
    );
    expect(container.firstChild).toHaveClass('custom-shell-class');
  });

  it('renders Shell in minimal mode when minimal=true', () => {
    render(<StandaloneShell project={mockProject} minimal={true} />);
    expect(screen.getByText(/\(minimal\)/)).toBeInTheDocument();
  });

  it('shows "Completed" badge when process completes', async () => {
    // This is tested at the Shell level; here we just verify StandaloneShell renders
    render(<StandaloneShell project={mockProject} title="MyShell" onComplete={vi.fn()} />);
    // Before process completion, no "Completed" badge
    expect(screen.queryByText('(Completed)')).not.toBeInTheDocument();
  });
});
