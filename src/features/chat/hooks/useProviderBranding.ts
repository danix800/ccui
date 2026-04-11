import ClaudeLogo from '@/components/ClaudeLogo.jsx';
import CodexLogo from '@/components/CodexLogo.jsx';
import CursorLogo from '@/components/CursorLogo';
import OpencodeLogo from '@/components/OpencodeLogo';

/**
 * Returns the logo component and display name for the current provider.
 * Reads from localStorage so the value is stable per render.
 */
export function useProviderBranding() {
  const provider = localStorage.getItem('selected-provider') || 'claude';

  const Logo =
    provider === 'cursor'
      ? CursorLogo
      : provider === 'codex'
        ? CodexLogo
        : provider === 'opencode'
          ? OpencodeLogo
          : ClaudeLogo;

  const name =
    provider === 'cursor'
      ? 'Cursor'
      : provider === 'codex'
        ? 'Codex'
        : provider === 'opencode'
          ? 'OpenCode'
          : 'Claude';

  return { Logo, name };
}
