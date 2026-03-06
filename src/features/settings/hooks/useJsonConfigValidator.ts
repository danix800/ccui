import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { validateMcpConfig } from '@/features/shared';

interface UseJsonConfigValidatorReturn {
  jsonValidationError: string;
  setJsonValidationError: (error: string) => void;
  validateJsonConfig: (jsonInput: string) => boolean;
}

function useJsonConfigValidator(): UseJsonConfigValidatorReturn {
  const { t } = useTranslation('settings');
  const [jsonValidationError, setJsonValidationError] = useState<string>('');

  const validateJsonConfig = (jsonInput: string): boolean => {
    const validation = validateMcpConfig(jsonInput);

    if (!validation.isValid) {
      // Map generic errors to translated errors
      let translatedError = '';
      if (validation.error?.includes('Missing required field: type')) {
        translatedError = t('mcpForm.validation.missingType');
      } else if (validation.error?.includes('STDIO transport requires command')) {
        translatedError = t('mcpForm.validation.stdioRequiresCommand');
      } else if (validation.error?.includes('transport requires url field')) {
        const type = validation.error.includes('HTTP') ? 'http' : 'sse';
        translatedError = t('mcpForm.validation.httpRequiresUrl', { type });
      } else {
        translatedError = t('mcpForm.validation.invalidJson');
      }

      setJsonValidationError(translatedError);
      return false;
    } else {
      setJsonValidationError('');
      return true;
    }
  };

  return {
    jsonValidationError,
    setJsonValidationError,
    validateJsonConfig,
  };
}

export default useJsonConfigValidator;
