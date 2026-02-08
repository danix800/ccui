// Settings feature public API
export const FEATURE_NAME = 'settings';

// Main settings components
export { default as Settings } from './components/Settings';
export { default as QuickSettingsPanel } from './components/QuickSettingsPanel';
export { default as DarkModeToggle } from './components/DarkModeToggle';
export { default as ApiKeysSettings } from './components/ApiKeysSettings';
export { default as CredentialsSettings } from './components/CredentialsSettings';

// Settings sub-components
export { default as AppearanceTab } from './components/AppearanceTab';
export { default as AppearanceSettings } from './components/AppearanceSettings';
export { default as TabNavigation } from './components/TabNavigation';
export { default as SettingsHeader } from './components/SettingsHeader';
export { default as SettingsFooter } from './components/SettingsFooter';

// Main settings hooks
export { useSettings, useSettingsPersistence } from './hooks/useSettings';
export { default as useKeyManagement } from './hooks/useKeyManagement';
export { default as useJsonConfigValidator } from './hooks/useJsonConfigValidator';