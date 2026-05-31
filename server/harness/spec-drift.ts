import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { SpecDriftItem } from '@shared/types/harness';

const log = createLogger(import.meta.url);

// F-U2 (Sprint 4): re-export canonical SpecDriftItem for backward
// compatibility so callers that previously imported from spec-drift.ts
// continue to work.
export type { SpecDriftItem };

export interface SpecDrift {
  specRef: string;
  mismatchType: 'enum_mismatch' | 'rename' | 'missing';
  evidence: string;
}

interface DetectInput {
  workdir: string;
  specRef: string;
  sinceRef: string;
}

/**
 * Strip GIT_* env vars (except GIT_TERMINAL_PROMPT) so a caller's
 * GIT_DIR / GIT_INDEX_FILE / GIT_WORK_TREE from husky or lint-staged cannot
 * hijack `cwd` and silently return diffs from the OUTER repo. The detector
 * runs inside `fl_validate` which can also be invoked from a pre-commit
 * hook context where these are set (Sprint 2 F-I4 leak vector).
 */
function scrubbedEnv(): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_')) continue;
    if (v !== undefined) out[k] = v;
  }
  out.GIT_TERMINAL_PROMPT = '0';
  return out;
}

/**
 * Best-effort spec-drift detector. Parses enum patterns in the spec
 * (`enum: \`a | b | c\``) and grep-matches against the committed diff
 * between `sinceRef..HEAD`. When the spec mentions one set of literals
 * but the diff introduces a `Set([...])` literal of the SAME arity with
 * ZERO overlap, that pair is reported as `enum_mismatch`.
 *
 * Heuristic — false negatives are acceptable (only one impl pattern
 * matched; only TS/TSX/Py file extensions diff-scanned). False positives
 * surface as Evaluator review items rather than block the run.
 */
export async function detectSpecDrift(input: DetectInput): Promise<SpecDrift[]> {
  const { workdir, specRef, sinceRef } = input;
  const specAbs = path.join(workdir, specRef);
  if (!fs.existsSync(specAbs)) {
    log.warn(`spec-drift: spec file not found ${specAbs}`);
    return [];
  }
  const specText = fs.readFileSync(specAbs, 'utf8');

  const enumPattern = /\benum:\s*`([^`]+)`/gi;
  const specEnums: { values: string[]; raw: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = enumPattern.exec(specText)) !== null) {
    const values = m[1]
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (values.length >= 2) specEnums.push({ values, raw: m[0] });
  }
  if (specEnums.length === 0) return [];

  let diffOutput: string;
  try {
    diffOutput = execFileSync('git', ['diff', `${sinceRef}..HEAD`, '--', '*.ts', '*.tsx', '*.py'], {
      cwd: workdir,
      env: scrubbedEnv(),
      encoding: 'utf8',
    });
  } catch (e) {
    log.warn(`spec-drift: git diff failed: ${String(e)}`);
    return [];
  }

  const drifts: SpecDrift[] = [];
  const implPattern = /Set\(\s*\[\s*(['"][^'"]+['"](?:\s*,\s*['"][^'"]+['"])*)\s*\]\s*\)/g;
  const implMatches: string[][] = [];
  let im: RegExpExecArray | null;
  while ((im = implPattern.exec(diffOutput)) !== null) {
    const vals = im[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, ''));
    implMatches.push(vals);
  }
  for (const { values: specVals, raw } of specEnums) {
    for (const implVals of implMatches) {
      const specSet = new Set(specVals);
      const implSet = new Set(implVals);
      const overlap = [...specSet].filter((v) => implSet.has(v));
      if (overlap.length === 0 && implVals.length === specVals.length) {
        drifts.push({
          specRef,
          mismatchType: 'enum_mismatch',
          evidence: `spec says ${JSON.stringify(specVals)}, impl uses ${JSON.stringify(implVals)} (zero overlap). Spec excerpt: ${raw}`,
        });
      }
    }
  }
  return drifts;
}
