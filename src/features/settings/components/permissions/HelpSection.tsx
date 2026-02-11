import { useTranslation } from 'react-i18next';

type AgentType = 'claude' | 'cursor';

interface HelpSectionProps {
  agent?: string;
}

export const HelpSection: React.FC<HelpSectionProps> = ({ agent = 'claude' }) => {
  const { t } = useTranslation('settings');

  const colorClasses = {
    claude: {
      bg: 'bg-blue-50 dark:bg-blue-900/20',
      border: 'border-blue-200 dark:border-blue-800',
      titleText: 'text-blue-900 dark:text-blue-100',
      bodyText: 'text-blue-800 dark:text-blue-200',
      codeText: 'bg-blue-100 dark:bg-blue-800',
    },
    cursor: {
      bg: 'bg-purple-50 dark:bg-purple-900/20',
      border: 'border-purple-200 dark:border-purple-800',
      titleText: 'text-purple-900 dark:text-purple-100',
      bodyText: 'text-purple-800 dark:text-purple-200',
      codeText: 'bg-purple-100 dark:bg-purple-800',
    },
  };

  const validAgent: AgentType = agent === 'cursor' ? 'cursor' : 'claude';
  const classes = colorClasses[validAgent];
  const examples =
    agent === 'cursor'
      ? [
          { code: '"Shell(ls)"', key: 'permissions.shellExamples.ls' },
          { code: '"Shell(git status)"', key: 'permissions.shellExamples.gitStatus' },
          { code: '"Shell(npm install)"', key: 'permissions.shellExamples.npmInstall' },
          { code: '"Shell(rm -rf)"', key: 'permissions.shellExamples.rmRf' },
        ]
      : [
          { code: '"Bash(git log:*)"', key: 'permissions.toolExamples.bashGitLog' },
          { code: '"Bash(git diff:*)"', key: 'permissions.toolExamples.bashGitDiff' },
          { code: '"Write"', key: 'permissions.toolExamples.write' },
          { code: '"Bash(rm:*)"', key: 'permissions.toolExamples.bashRm' },
        ];

  const titleKey =
    agent === 'cursor' ? 'permissions.shellExamples.title' : 'permissions.toolExamples.title';

  return (
    <div className={`${classes.bg} border ${classes.border} rounded-lg p-4`}>
      <h4 className={`font-medium ${classes.titleText} mb-2`}>{t(titleKey)}</h4>
      <ul className={`text-sm ${classes.bodyText} space-y-1`}>
        {examples.map((example, index) => (
          <li key={index}>
            <code className={`${classes.codeText} px-1 rounded`}>{example.code}</code>{' '}
            {t(example.key)}
          </li>
        ))}
      </ul>
    </div>
  );
};
