import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import StepContent from '@/components/StepContent';

vi.mock('@/utils/mcpConfigHelpers', () => ({
  copyMCPConfig: vi.fn(),
  getMCPConfigText: vi.fn().mockReturnValue('{}'),
}));

const baseSetupData = {
  projectRoot: '/path/to/project',
  initGit: false,
  storeTasksInGit: false,
  addAliases: false,
  skipInstall: false,
  rules: [],
  mcpConfigured: false,
  prdContent: '',
};

describe('StepContent', () => {
  it('renders null when setupData is not provided', () => {
    const { container } = render(<StepContent />);
    expect(container.firstChild).toBeNull();
  });

  it('renders null when setupData is undefined', () => {
    const { container } = render(<StepContent currentStep={1} setupData={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders step 1 with project configuration', () => {
    render(<StepContent currentStep={1} setupData={baseSetupData} setSetupData={vi.fn()} />);
    expect(screen.getByText('Project Configuration')).toBeInTheDocument();
  });

  it('shows project root input in step 1', () => {
    render(<StepContent currentStep={1} setupData={baseSetupData} setSetupData={vi.fn()} />);
    const input = screen.getByPlaceholderText('/path/to/your/project');
    expect(input).toBeInTheDocument();
    expect((input as HTMLInputElement).value).toBe('/path/to/project');
  });

  it('calls setSetupData when projectRoot input changes in step 1', () => {
    const setSetupData = vi.fn();
    render(<StepContent currentStep={1} setupData={baseSetupData} setSetupData={setSetupData} />);
    const input = screen.getByPlaceholderText('/path/to/your/project');
    fireEvent.change(input, { target: { value: '/new/path' } });
    expect(setSetupData).toHaveBeenCalled();
  });

  it('renders initGit checkbox in step 1', () => {
    render(<StepContent currentStep={1} setupData={baseSetupData} setSetupData={vi.fn()} />);
    expect(screen.getByText('Initialize Git repository')).toBeInTheDocument();
  });

  it('renders storeTasksInGit checkbox in step 1', () => {
    render(<StepContent currentStep={1} setupData={baseSetupData} setSetupData={vi.fn()} />);
    expect(screen.getByText('Store tasks in Git')).toBeInTheDocument();
  });

  it('renders step 2 content (non-null with setup data)', () => {
    const { container } = render(
      <StepContent currentStep={2} setupData={baseSetupData} setSetupData={vi.fn()} />
    );
    // Step 2 exists and renders something
    expect(container.firstChild).not.toBeNull();
  });

  it('renders step 3 content', () => {
    const { container } = render(
      <StepContent currentStep={3} setupData={baseSetupData} setSetupData={vi.fn()} />
    );
    expect(container.firstChild).not.toBeNull();
  });

  it('renders step 4 content', () => {
    const { container } = render(
      <StepContent currentStep={4} setupData={baseSetupData} setSetupData={vi.fn()} />
    );
    expect(container.firstChild).not.toBeNull();
  });
});
