import ClaudeLogo from '@/components/ClaudeLogo.jsx';
import CodexLogo from '@/components/CodexLogo.jsx';
import CursorLogo from '@/components/CursorLogo';
import DshLogo from '@/components/DshLogo';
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
          : provider === 'dsh'
            ? DshLogo
            : ClaudeLogo;

  const name =
    provider === 'cursor'
      ? 'Cursor'
      : provider === 'codex'
        ? 'Codex'
        : provider === 'opencode'
          ? 'OpenCode'
          : provider === 'dsh'
            ? 'DeepSeek Harness'
            : 'Claude';

  return { Logo, name };
}
