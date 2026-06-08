import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import ViewSegment from '@/components/hub/ViewSegment';

describe('ViewSegment i18n', () => {
  it('renders English labels via t()', () => {
    render(<ViewSegment value="today" onChange={() => {}} />);
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Week')).toBeInTheDocument();
    expect(screen.getByText('All')).toBeInTheDocument();
    expect(screen.getByLabelText('View window')).toBeInTheDocument();
  });
});
