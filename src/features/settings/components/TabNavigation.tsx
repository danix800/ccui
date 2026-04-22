import {
  Bell,
  Bot,
  Brain,
  ClipboardList,
  GitBranch,
  Key,
  Keyboard,
  Palette,
  Volume2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface TabNavigationProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

const TabNavigation: React.FC<TabNavigationProps> = ({ activeTab, setActiveTab }) => {
  const { t } = useTranslation('settings');

  const tabs = [
    {
      id: 'agents',
      label: (
        <>
          <Bot className="w-4 h-4 inline mr-2" />
          {t('mainTabs.agents')}
        </>
      ),
    },
    {
      id: 'appearance',
      label: (
        <>
          <Palette className="w-4 h-4 inline mr-2" />
          {t('mainTabs.appearance')}
        </>
      ),
    },
    {
      id: 'tts',
      label: (
        <>
          <Volume2 className="w-4 h-4 inline mr-2" />
          {t('mainTabs.tts')}
        </>
      ),
    },
    {
      id: 'git',
      label: (
        <>
          <GitBranch className="w-4 h-4 inline mr-2" />
          {t('mainTabs.git')}
        </>
      ),
    },
    {
      id: 'api',
      label: (
        <>
          <Key className="w-4 h-4 inline mr-2" />
          {t('mainTabs.apiTokens')}
        </>
      ),
    },
    {
      id: 'tasks',
      label: (
        <>
          <ClipboardList className="w-4 h-4 inline mr-2" />
          {t('mainTabs.tasks')}
        </>
      ),
    },
    {
      id: 'knowledge',
      label: (
        <>
          <Brain className="w-4 h-4 inline mr-2" />
          {t('mainTabs.knowledge', 'Knowledge')}
        </>
      ),
    },
    {
      id: 'notifications',
      label: (
        <>
          <Bell className="w-4 h-4 inline mr-2" />
          {t('mainTabs.notifications', 'Notifications')}
        </>
      ),
    },
    {
      id: 'shortcuts',
      label: (
        <>
          <Keyboard className="w-4 h-4 inline mr-2" />
          {t('mainTabs.shortcuts')}
        </>
      ),
    },
  ];

  return (
    <div className="border-b border-border">
      <div className="flex px-4 md:px-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default TabNavigation;
