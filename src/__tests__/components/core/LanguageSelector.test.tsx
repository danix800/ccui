import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import LanguageSelector from '@/components/LanguageSelector';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

vi.mock('@/i18n/languages', () => ({
  languages: [
    { value: 'en', label: 'English', nativeName: 'English' },
    { value: 'zh-CN', label: 'Simplified Chinese', nativeName: '简体中文' },
  ],
}));

describe('LanguageSelector (full style)', () => {
  it('renders a select element', () => {
    render(<LanguageSelector />);
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });

  it('renders language options', () => {
    render(<LanguageSelector />);
    expect(screen.getByText('English')).toBeInTheDocument();
    expect(screen.getByText('简体中文')).toBeInTheDocument();
  });

  it('renders the language label', () => {
    render(<LanguageSelector />);
    expect(screen.getByText('account.languageLabel')).toBeInTheDocument();
  });
});

describe('LanguageSelector (compact style)', () => {
  it('renders in compact mode', () => {
    render(<LanguageSelector compact />);
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });

  it('shows the language icon label in compact mode', () => {
    render(<LanguageSelector compact />);
    // The key is rendered as-is because t() returns the key
    expect(screen.getByText('account.language')).toBeInTheDocument();
  });
});
