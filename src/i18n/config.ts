/**
 * i18n Configuration
 *
 * Configures i18next for internationalization support.
 * Features:
 * - Lazy-loading of translation namespaces
 * - Language detection from localStorage
 * - Fallback to English for missing translations
 * - Development mode warnings for missing keys
 */

import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';

// Import translation resources
import { languages } from '@/i18n/languages';
import enAuth from '@/i18n/locales/en/auth.json';
import enChat from '@/i18n/locales/en/chat.json';
import enCodeEditor from '@/i18n/locales/en/codeEditor.json';
import enCommon from '@/i18n/locales/en/common.json';
import enConductor from '@/i18n/locales/en/conductor.json';
import enSettings from '@/i18n/locales/en/settings.json';
import enShare from '@/i18n/locales/en/share.json';
import enSidebar from '@/i18n/locales/en/sidebar.json';
import zhAuth from '@/i18n/locales/zh-CN/auth.json';
import zhChat from '@/i18n/locales/zh-CN/chat.json';
import zhCodeEditor from '@/i18n/locales/zh-CN/codeEditor.json';
import zhCommon from '@/i18n/locales/zh-CN/common.json';
import zhConductor from '@/i18n/locales/zh-CN/conductor.json';
import zhSettings from '@/i18n/locales/zh-CN/settings.json';
import zhShare from '@/i18n/locales/zh-CN/share.json';
import zhSidebar from '@/i18n/locales/zh-CN/sidebar.json';
import { createLogger } from '@/utils/logger';

const log = createLogger('i18nConfig');

// Import supported languages configuration

// Get saved language preference from localStorage
const getSavedLanguage = (): string => {
  try {
    const saved = localStorage.getItem('userLanguage');
    // Validate that the saved language is supported
    if (saved && languages.some((lang) => lang.value === saved)) {
      return saved;
    }
    return 'en';
  } catch {
    return 'en';
  }
};

// Initialize i18next
i18n
  .use(LanguageDetector) // Detect user language
  .use(initReactI18next) // Pass i18n instance to react-i18next
  .init({
    // Resources containing all translations
    resources: {
      en: {
        common: enCommon,
        settings: enSettings,
        auth: enAuth,
        sidebar: enSidebar,
        chat: enChat,
        codeEditor: enCodeEditor,
        conductor: enConductor,
        share: enShare,
      },
      'zh-CN': {
        common: zhCommon,
        settings: zhSettings,
        auth: zhAuth,
        sidebar: zhSidebar,
        chat: zhChat,
        codeEditor: zhCodeEditor,
        conductor: zhConductor,
        share: zhShare,
      },
    },

    // Default language
    lng: getSavedLanguage(),

    // Fallback language when a translation is missing
    fallbackLng: 'en',

    // Enable debug mode in development (logs missing keys to console)
    debug: import.meta.env.DEV,

    // Namespaces - load only what's needed
    ns: ['common', 'settings', 'auth', 'sidebar', 'chat', 'codeEditor', 'conductor', 'share'],
    defaultNS: 'common',

    // Key separator for nested keys (default: '.')
    keySeparator: '.',

    // Namespace separator (default: ':')
    nsSeparator: ':',

    // Save missing translations (disabled - requires manual review)
    saveMissing: false,

    // Interpolation settings
    interpolation: {
      escapeValue: false, // React already escapes values
    },

    // React-specific settings
    react: {
      useSuspense: true, // Use Suspense for lazy-loading
      bindI18n: 'languageChanged', // Re-render on language change
      bindI18nStore: false, // Don't re-render on resource changes
    },

    // Detection options
    detection: {
      // Order of language detection (local storage first)
      order: ['localStorage'],

      // Keys to look for in localStorage
      lookupLocalStorage: 'userLanguage',

      // Cache user language
      caches: ['localStorage'],
    },
  });

// Save language preference when it changes
i18n.on('languageChanged', (lng: string) => {
  try {
    localStorage.setItem('userLanguage', lng);
  } catch (error) {
    log.error('failed to save language preference', { err: error });
  }
});

export default i18n;
