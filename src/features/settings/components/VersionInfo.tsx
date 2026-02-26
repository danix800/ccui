import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { ReleaseInfo } from '@/types/hooks';

interface VersionInfoProps {
  latestVersion: string | null;
  releaseInfo: ReleaseInfo | null;
  updateAvailable?: boolean;
  version?: string;
}

const VersionInfo: React.FC<VersionInfoProps> = ({
  version,
  updateAvailable,
  latestVersion,
  releaseInfo,
}) => {
  const { t } = useTranslation('settings');

  return (
    <div className="pt-6 border-t border-border/50">
      <div className="flex items-center justify-between text-xs italic text-muted-foreground/60">
        <a
          href={releaseInfo?.htmlUrl || 'https://github.com/siteboon/claudecodeui/releases'}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-muted-foreground transition-colors"
        >
          v{version}
        </a>
        {updateAvailable && latestVersion && (
          <a
            href={releaseInfo?.htmlUrl || 'https://github.com/siteboon/claudecodeui/releases'}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-2 py-0.5 bg-green-500/10 text-green-600 dark:text-green-400 rounded-full hover:bg-green-500/20 transition-colors not-italic font-medium"
          >
            <span className="text-[10px]">
              {t('apiKeys.version.updateAvailable', { version: latestVersion })}
            </span>
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
        )}
      </div>
    </div>
  );
};

export default VersionInfo;
