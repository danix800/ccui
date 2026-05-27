// src/features/settings/components/KnowledgeTab.tsx
import { AlertCircle, Check, Loader2, RotateCcw, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useKnowledgeConfig } from '@/features/settings/hooks/useKnowledgeConfig';

import type { ConfigItem } from '@/features/settings/hooks/useKnowledgeConfig';

function ToggleSwitch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors focus:ring-2 focus:ring-blue-500 ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-700'}`}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
    >
      <span
        className={`${
          checked ? 'translate-x-6' : 'translate-x-1'
        } inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform`}
      />
    </button>
  );
}

function SliderInput({
  config,
  onChange,
  disabled,
}: {
  config: ConfigItem;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={config.minBound}
        max={config.maxBound}
        step={config.step}
        value={config.value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        disabled={disabled}
        className={`flex-1 h-2 rounded-lg appearance-none bg-gray-200 dark:bg-gray-700 ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      />
      <input
        type="number"
        min={config.minBound}
        max={config.maxBound}
        step={config.step}
        value={config.value}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!isNaN(v) && v >= config.minBound && v <= config.maxBound) onChange(v);
        }}
        disabled={disabled}
        className={`w-20 px-2 py-1 text-sm rounded border border-border bg-background text-foreground text-center ${
          disabled ? 'opacity-50 cursor-not-allowed' : ''
        }`}
      />
    </div>
  );
}

function ConfigRow({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between py-4 border-b border-border last:border-b-0">
      <div className="flex-1 pr-4">
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{description}</div>
      </div>
      <div className="flex-shrink-0 w-48">{children}</div>
    </div>
  );
}

const CONFIG_KEYS = [
  'injection.enabled',
  'injection.catalog_size',
  'injection.min_confidence',
  'injection.llm_selection',
  'injection.llm_model',
  'injection.llm_timeout',
];

export default function KnowledgeTab() {
  const { t } = useTranslation('settings');
  const { loading, saveStatus, error, updateLocal, save, resetToDefaults, getConfig } =
    useKnowledgeConfig();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const enabled = getConfig('injection.enabled');
  const isDisabled = enabled ? enabled.value === 0 : false;
  const llmSelectionOff = getConfig('injection.llm_selection')?.value !== 1;

  const renderConfig = (key: string) => {
    const config = getConfig(key);
    if (!config) return null;

    // injection.enabled OFF → disable everything except the toggle itself
    // injection.llm_selection OFF → additionally disable llm_timeout and llm_model
    let disabled = key !== 'injection.enabled' && isDisabled;
    if ((key === 'injection.llm_timeout' || key === 'injection.llm_model') && llmSelectionOff)
      disabled = true;
    const label = t(`knowledge.${key}.label`, key);
    const description = t(`knowledge.${key}.description`, '');

    if (config.type === 'enum' && config.enumOptions) {
      return (
        <ConfigRow key={key} label={label} description={description}>
          <select
            value={config.stringValue ?? ''}
            onChange={(e) => updateLocal(key, e.target.value)}
            disabled={disabled}
            className={`w-full px-2 py-1.5 text-sm rounded border border-border bg-background text-foreground ${
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            {config.enumOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </ConfigRow>
      );
    }

    if (config.isBoolean) {
      return (
        <ConfigRow key={key} label={label} description={description}>
          <div className="flex justify-end">
            <ToggleSwitch
              checked={config.value === 1}
              onChange={(v) => updateLocal(key, v ? 1 : 0)}
              disabled={disabled}
            />
          </div>
        </ConfigRow>
      );
    }

    return (
      <ConfigRow key={key} label={label} description={description}>
        <SliderInput config={config} onChange={(v) => updateLocal(key, v)} disabled={disabled} />
      </ConfigRow>
    );
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="space-y-0">{CONFIG_KEYS.map(renderConfig)}</div>

      {/* Save Button + Reset Button + Status */}
      <div className="flex items-center gap-3 pt-2">
        <button
          onClick={save}
          disabled={saveStatus === 'saving'}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {saveStatus === 'saving' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : saveStatus === 'saved' ? (
            <Check className="w-4 h-4" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {saveStatus === 'saving'
            ? t('knowledge.saving', 'Saving...')
            : saveStatus === 'saved'
              ? t('knowledge.saved', 'Saved')
              : t('knowledge.save', 'Save Settings')}
        </button>
        <button
          onClick={resetToDefaults}
          disabled={saveStatus === 'saving'}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md border border-border text-foreground hover:bg-muted disabled:opacity-50 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          {t('knowledge.resetDefaults', 'Reset Defaults')}
        </button>
        {error && (
          <div className="flex items-center gap-1 text-sm text-red-500">
            <AlertCircle className="w-4 h-4" />
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
