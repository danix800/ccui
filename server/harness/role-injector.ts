import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { HarnessRole } from '@shared/types/harness';

const log = createLogger(import.meta.url);

const ROLE_PATTERN = /<role>(generator|evaluator)<\/role>/;

const ROLES_DIR = path.join(import.meta.dirname, 'roles');

/**
 * Detect <role>...</role> tag in initial_message and replace it with
 * the full role prompt template from server/harness/roles/{role}.md.
 *
 * Returns the transformed message and the detected role (if any).
 */
export function injectRolePrompt(initialMessage: string): {
  message: string;
  role: HarnessRole | null;
} {
  const match = initialMessage.match(ROLE_PATTERN);
  if (!match) {
    return { message: initialMessage, role: null };
  }

  const role = match[1] as HarnessRole;
  const templatePath = path.join(ROLES_DIR, `${role}.md`);

  try {
    const template = fs.readFileSync(templatePath, 'utf8');
    const message = initialMessage.replace(ROLE_PATTERN, template);
    log.info('role prompt injected', { role, templateLength: template.length });
    return { message, role };
  } catch (error) {
    log.error('failed to read role template', { role, templatePath, err: error });
    // Fall through — return original message without injection
    return { message: initialMessage, role: null };
  }
}
