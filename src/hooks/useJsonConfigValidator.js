import { useState } from 'react';
import { useTranslation } from 'react-i18next';

function useJsonConfigValidator() {
  const { t } = useTranslation('settings');
  const [jsonValidationError, setJsonValidationError] = useState('');

  const validateJsonConfig = (jsonInput) => {
    try {
      if (jsonInput.trim()) {
        const parsed = JSON.parse(jsonInput);
        // Basic validation
        if (!parsed.type) {
          setJsonValidationError(t('mcpForm.validation.missingType'));
          return false;
        } else if (parsed.type === 'stdio' && !parsed.command) {
          setJsonValidationError(t('mcpForm.validation.stdioRequiresCommand'));
          return false;
        } else if ((parsed.type === 'http' || parsed.type === 'sse') && !parsed.url) {
          setJsonValidationError(t('mcpForm.validation.httpRequiresUrl', { type: parsed.type }));
          return false;
        } else {
          setJsonValidationError('');
          return true;
        }
      } else {
        setJsonValidationError('');
        return true; // Empty input is valid (not required yet)
      }
    } catch (err) {
      if (jsonInput.trim()) {
        setJsonValidationError(t('mcpForm.validation.invalidJson'));
      } else {
        setJsonValidationError('');
      }
      return false;
    }
  };

  return {
    jsonValidationError,
    setJsonValidationError,
    validateJsonConfig
  };
}

export default useJsonConfigValidator;