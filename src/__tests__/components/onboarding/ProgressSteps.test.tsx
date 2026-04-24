import { render, screen } from '@testing-library/react';
import { Settings, GitBranch, User } from 'lucide-react';
import { describe, it, expect } from 'vitest';

import ProgressSteps from '@/components/onboarding/ProgressSteps';

const mockSteps = [
  { title: 'Git Setup', required: true, icon: GitBranch },
  { title: 'Connect Agents', required: false, icon: Settings },
  { title: 'Profile', required: false, icon: User },
];

describe('ProgressSteps', () => {
  it('renders all step titles', () => {
    render(<ProgressSteps steps={mockSteps} currentStep={0} />);
    expect(screen.getByText('Git Setup')).toBeInTheDocument();
    expect(screen.getByText('Connect Agents')).toBeInTheDocument();
    expect(screen.getByText('Profile')).toBeInTheDocument();
  });

  it('shows "Required" for required steps', () => {
    render(<ProgressSteps steps={mockSteps} currentStep={0} />);
    expect(screen.getByText('Required')).toBeInTheDocument();
  });

  it('does not show "Required" for non-required steps', () => {
    const nonRequiredSteps = [{ title: 'Step 1', required: false, icon: Settings }];
    render(<ProgressSteps steps={nonRequiredSteps} currentStep={0} />);
    expect(screen.queryByText('Required')).not.toBeInTheDocument();
  });

  it('marks completed steps with green background', () => {
    const { container } = render(<ProgressSteps steps={mockSteps} currentStep={2} />);
    // Select the step circle divs (rounded-full, not h-0.5 connector lines)
    const greenCircles = container.querySelectorAll('.rounded-full.bg-green-500');
    // Steps 0 and 1 are completed (index < currentStep=2)
    expect(greenCircles.length).toBe(2);
  });

  it('marks current step with blue background', () => {
    const { container } = render(<ProgressSteps steps={mockSteps} currentStep={1} />);
    const blueCircles = container.querySelectorAll('.bg-blue-600');
    expect(blueCircles.length).toBe(1);
  });

  it('renders connectors between steps', () => {
    const { container } = render(<ProgressSteps steps={mockSteps} currentStep={0} />);
    const connectors = container.querySelectorAll('.h-0\\.5');
    // 3 steps have 2 connectors
    expect(connectors.length).toBe(2);
  });

  it('shows green connector for completed step transitions', () => {
    const { container } = render(<ProgressSteps steps={mockSteps} currentStep={2} />);
    const greenConnectors = container.querySelectorAll('.bg-green-500.h-0\\.5');
    // Both connectors should be green when on step 2
    expect(greenConnectors.length).toBe(2);
  });

  it('renders with a single step', () => {
    const singleStep = [{ title: 'Only Step', required: false, icon: Settings }];
    render(<ProgressSteps steps={singleStep} currentStep={0} />);
    expect(screen.getByText('Only Step')).toBeInTheDocument();
  });

  it('renders check icons for completed steps', () => {
    const { container } = render(<ProgressSteps steps={mockSteps} currentStep={2} />);
    // Check icons rendered via Lucide
    const svgs = container.querySelectorAll('.bg-green-500 svg');
    expect(svgs.length).toBeGreaterThan(0);
  });
});
