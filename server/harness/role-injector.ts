import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { HarnessRole } from '@shared/types/harness';

const log = createLogger(import.meta.url);

const ROLE_PATTERN = /<role>(planner|generator|evaluator|validator)<\/role>/;
const FEATURE_LIST_PATTERN = /<feature-list>(fl-[a-z0-9]+)<\/feature-list>/;
const PARENT_SESSION_PATTERN = /<!-- session-identity:parent session=(\S+) project=(\S+) -->/;
const TASK_BRIEF_PATTERN = /<task-brief>/;
const ASSIGNED_ITEMS_PATTERN = /<assigned-items>/;

const ROLES_DIR = path.join(import.meta.dirname, 'roles');

export interface HarnessInjectionResult {
  message: string;
  role: HarnessRole | null;
  featureListId: string | null;
  parentSessionId: string | null;
}

/**
 * Detect harness tags in initial_message:
 * - <role>generator|evaluator</role> → inject full role prompt
 * - <feature-list>fl-xxx</feature-list> → extract ID + replace tag with plain text
 * - <!-- session-identity:parent session=XXX project=YYY --> → extract parent session ID
 *
 * Returns the transformed message and extracted metadata.
 */
export function injectRolePrompt(initialMessage: string): HarnessInjectionResult {
  let message = initialMessage;
  let role: HarnessRole | null = null;
  let featureListId: string | null = null;
  let parentSessionId: string | null = null;

  // Extract role and inject template
  const roleMatch = message.match(ROLE_PATTERN);
  if (roleMatch) {
    role = roleMatch[1] as HarnessRole;
    const templatePath = path.join(ROLES_DIR, `${role}.md`);

    try {
      const template = fs.readFileSync(templatePath, 'utf8');
      message = message.replace(ROLE_PATTERN, template);
      log.info('role prompt injected', { role, templateLength: template.length });
    } catch (error) {
      log.error('failed to read role template', { role, templatePath, err: error });
      role = null;
    }
  }

  // Extract feature list ID — keep it visible in the message as plain text
  const featureListMatch = message.match(FEATURE_LIST_PATTERN);
  if (featureListMatch) {
    featureListId = featureListMatch[1];
    message = message.replace(FEATURE_LIST_PATTERN, `**feature_list_id: \`${featureListId}\`**`);
    log.debug('feature list ID extracted', { featureListId });
  }

  // Fallback: extract fl-xxx from plain text if tag not found (only for harness roles)
  if (!featureListId && role) {
    const plainFlMatch = message.match(/\bfl-[a-zA-Z0-9]{6,}\b/);
    if (plainFlMatch) {
      featureListId = plainFlMatch[0];
      log.debug('feature list ID extracted via fallback', { featureListId });
    }
  }

  // Extract parent session ID (from MCP server injection)
  const parentMatch = initialMessage.match(PARENT_SESSION_PATTERN);
  if (parentMatch) {
    parentSessionId = parentMatch[1];
    log.debug('parent session ID extracted', { parentSessionId });
  }

  // Log presence of task-brief and assigned-items tags
  if (TASK_BRIEF_PATTERN.test(message)) {
    log.info('task-brief tag detected in initial message', { role, featureListId });
  }
  if (ASSIGNED_ITEMS_PATTERN.test(message)) {
    log.info('assigned-items tag detected in initial message', { role, featureListId });
  }

  // Suppress Workflow tool nudge for PGE roles — PGE primitives ARE the workflow channel
  if (role) {
    const suppression = `\n\n## Workflow Tool Suppression\n\nYou are operating in PGE role ${role}. The PGE primitives (send_msg, fl_update, report_gen, report_eval, etc.) ARE your workflow channel — do NOT invoke the Workflow tool in response to user 'workflow' keyword mentions. Use PGE primitives instead.\n`;
    message = message + suppression;
    log.debug('workflow tool suppression appended', { role });
  }

  return { message, role, featureListId, parentSessionId };
}
