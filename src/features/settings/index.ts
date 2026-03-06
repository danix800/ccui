// Settings feature public API
export const FEATURE_NAME = 'settings';

// Main settings components
export { default as Settings } from '@/features/settings/components/Settings';
export { default as QuickSettingsPanel } from '@/features/settings/components/QuickSettingsPanel';
export { default as DarkModeToggle } from '@/features/settings/components/DarkModeToggle';
export { default as ApiKeysSettings } from '@/features/settings/components/ApiKeysSettings';
export { default as CredentialsSettings } from '@/features/settings/components/CredentialsSettings';

// Settings sub-components
export { default as AppearanceTab } from '@/features/settings/components/AppearanceTab';
export { default as AppearanceSettings } from '@/features/settings/components/AppearanceSettings';
export { default as TabNavigation } from '@/features/settings/components/TabNavigation';
export { default as SettingsHeader } from '@/features/settings/components/SettingsHeader';
export { default as SettingsFooter } from '@/features/settings/components/SettingsFooter';

// Main settings hooks
export { useSettings, useSettingsPersistence } from '@/features/settings/hooks/useSettings';
export { default as useJsonConfigValidator } from '@/features/settings/hooks/useJsonConfigValidator';
