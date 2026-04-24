import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import TokenUsagePie from '@/components/TokenUsagePie';

describe('TokenUsagePie', () => {
  it('renders null when used is undefined', () => {
    const { container } = render(<TokenUsagePie total={1000} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders null when total is undefined', () => {
    const { container } = render(<TokenUsagePie used={500} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders null when total is 0', () => {
    const { container } = render(<TokenUsagePie used={0} total={0} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders null when total is negative', () => {
    const { container } = render(<TokenUsagePie used={100} total={-1} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the percentage text for normal usage', () => {
    render(<TokenUsagePie used={250} total={1000} />);
    expect(screen.getByText('25.0%')).toBeInTheDocument();
  });

  it('renders 0.0% when used is 0 and total is positive', () => {
    render(<TokenUsagePie used={0} total={1000} />);
    expect(screen.getByText('0.0%')).toBeInTheDocument();
  });

  it('caps percentage at 100% when used exceeds total', () => {
    render(<TokenUsagePie used={1500} total={1000} />);
    expect(screen.getByText('100.0%')).toBeInTheDocument();
  });

  it('includes a tooltip with the raw token counts', () => {
    const { container } = render(<TokenUsagePie used={500} total={1000} />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.getAttribute('title')).toContain('500');
    expect(wrapper.getAttribute('title')).toContain('1,000');
  });

  it('renders an SVG element', () => {
    const { container } = render(<TokenUsagePie used={500} total={1000} />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });
});
