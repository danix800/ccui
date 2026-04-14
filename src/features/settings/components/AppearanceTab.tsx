import { Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import LanguageSelector from '@/components/LanguageSelector';
import { useTheme } from '@/contexts/useTheme';

interface AppearanceTabProps {
  codeEditorFontSize?: number;
  codeEditorLineNumbers?: boolean;
  codeEditorShowMinimap?: boolean;
  codeEditorTheme?: string;
  codeEditorWordWrap?: boolean;
  editorConnectionMode?: string;
  projectSortOrder?: string;
  setCodeEditorFontSize?: (size: number) => void;
  setCodeEditorLineNumbers?: (show: boolean) => void;
  setCodeEditorShowMinimap?: (show: boolean) => void;
  setCodeEditorTheme?: (theme: string) => void;
  setCodeEditorWordWrap?: (wrap: boolean) => void;
  setEditorConnectionMode?: (mode: string) => void;
  setProjectSortOrder?: (order: string) => void;
}

const AppearanceTab: React.FC<AppearanceTabProps> = ({
  projectSortOrder,
  setProjectSortOrder,
  codeEditorTheme,
  setCodeEditorTheme,
  codeEditorWordWrap,
  setCodeEditorWordWrap,
  codeEditorShowMinimap,
  setCodeEditorShowMinimap,
  codeEditorLineNumbers,
  setCodeEditorLineNumbers,
  codeEditorFontSize,
  setCodeEditorFontSize,
  editorConnectionMode,
  setEditorConnectionMode,
}) => {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { t } = useTranslation('settings');

  return (
    <div className="space-y-6 md:space-y-8">
      {/* Theme Settings */}
      <div className="space-y-4">
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.darkMode.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.darkMode.description')}
              </div>
            </div>
            <button
              onClick={toggleDarkMode}
              className="relative inline-flex h-8 w-14 items-center rounded-full bg-gray-200 dark:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
              role="switch"
              aria-checked={isDarkMode}
              aria-label="Toggle dark mode"
            >
              <span className="sr-only">Toggle dark mode</span>
              <span
                className={`${
                  isDarkMode ? 'translate-x-7' : 'translate-x-1'
                } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200 flex items-center justify-center`}
              >
                {isDarkMode ? (
                  <Moon className="w-3.5 h-3.5 text-gray-700" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-yellow-500" />
                )}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Language Selector */}
      <div className="space-y-4">
        <LanguageSelector />
      </div>

      {/* Project Sorting */}
      <div className="space-y-4">
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.projectSorting.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.projectSorting.description')}
              </div>
            </div>
            <select
              value={projectSortOrder}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setProjectSortOrder?.(e.target.value)
              }
              className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2 w-32"
            >
              <option value="name">{t('appearanceSettings.projectSorting.alphabetical')}</option>
              <option value="date">{t('appearanceSettings.projectSorting.recentActivity')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Code Editor Settings */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-foreground">
          {t('appearanceSettings.codeEditor.title')}
        </h3>

        {/* Editor Theme */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.theme.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.theme.description')}
              </div>
            </div>
            <button
              onClick={() => setCodeEditorTheme?.(codeEditorTheme === 'dark' ? 'light' : 'dark')}
              className="relative inline-flex h-8 w-14 items-center rounded-full bg-gray-200 dark:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
              role="switch"
              aria-checked={codeEditorTheme === 'dark'}
              aria-label="Toggle editor theme"
            >
              <span className="sr-only">Toggle editor theme</span>
              <span
                className={`${
                  codeEditorTheme === 'dark' ? 'translate-x-7' : 'translate-x-1'
                } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200 flex items-center justify-center`}
              >
                {codeEditorTheme === 'dark' ? (
                  <Moon className="w-3.5 h-3.5 text-gray-700" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-yellow-500" />
                )}
              </span>
            </button>
          </div>
        </div>

        {/* Word Wrap */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.wordWrap.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.wordWrap.description')}
              </div>
            </div>
            <button
              onClick={() => setCodeEditorWordWrap?.(!codeEditorWordWrap)}
              className="relative inline-flex h-8 w-14 items-center rounded-full bg-gray-200 dark:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
              role="switch"
              aria-checked={codeEditorWordWrap}
              aria-label="Toggle word wrap"
            >
              <span className="sr-only">Toggle word wrap</span>
              <span
                className={`${
                  codeEditorWordWrap ? 'translate-x-7' : 'translate-x-1'
                } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200`}
              />
            </button>
          </div>
        </div>

        {/* Show Minimap */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.showMinimap.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.showMinimap.description')}
              </div>
            </div>
            <button
              onClick={() => setCodeEditorShowMinimap?.(!codeEditorShowMinimap)}
              className="relative inline-flex h-8 w-14 items-center rounded-full bg-gray-200 dark:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
              role="switch"
              aria-checked={codeEditorShowMinimap}
              aria-label="Toggle minimap"
            >
              <span className="sr-only">Toggle minimap</span>
              <span
                className={`${
                  codeEditorShowMinimap ? 'translate-x-7' : 'translate-x-1'
                } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200`}
              />
            </button>
          </div>
        </div>

        {/* Show Line Numbers */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.lineNumbers.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.lineNumbers.description')}
              </div>
            </div>
            <button
              onClick={() => setCodeEditorLineNumbers?.(!codeEditorLineNumbers)}
              className="relative inline-flex h-8 w-14 items-center rounded-full bg-gray-200 dark:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
              role="switch"
              aria-checked={codeEditorLineNumbers}
              aria-label="Toggle line numbers"
            >
              <span className="sr-only">Toggle line numbers</span>
              <span
                className={`${
                  codeEditorLineNumbers ? 'translate-x-7' : 'translate-x-1'
                } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200`}
              />
            </button>
          </div>
        </div>

        {/* Font Size */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.fontSize.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.fontSize.description')}
              </div>
            </div>
            <select
              value={codeEditorFontSize}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setCodeEditorFontSize?.(Number(e.target.value))
              }
              className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2 w-24"
            >
              <option value="10">10px</option>
              <option value="11">11px</option>
              <option value="12">12px</option>
              <option value="13">13px</option>
              <option value="14">14px</option>
              <option value="15">15px</option>
              <option value="16">16px</option>
              <option value="18">18px</option>
              <option value="20">20px</option>
            </select>
          </div>
        </div>

        {/* Connection Mode */}
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">
                {t('appearanceSettings.codeEditor.connectionMode.label')}
              </div>
              <div className="text-sm text-muted-foreground">
                {t('appearanceSettings.codeEditor.connectionMode.description')}
              </div>
            </div>
            <select
              value={editorConnectionMode || 'proxy'}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setEditorConnectionMode?.(e.target.value)
              }
              className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2 w-24"
            >
              <option value="proxy">
                {t('appearanceSettings.codeEditor.connectionMode.proxy')}
              </option>
              <option value="direct">
                {t('appearanceSettings.codeEditor.connectionMode.direct')}
              </option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppearanceTab;
