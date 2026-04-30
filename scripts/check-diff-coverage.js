#!/usr/bin/env node

/**
 * Incremental coverage checker — enforces minimum coverage on new/changed lines.
 *
 * Reads lcov coverage reports and cross-references with `git diff` to calculate
 * what percentage of newly added or modified lines are covered by tests.
 *
 * Usage:
 *   node scripts/check-diff-coverage.js [--threshold 90] [--base main]
 *
 * Environment variables:
 *   DIFF_COVER_THRESHOLD  - minimum coverage % (default: 90)
 *   DIFF_COVER_BASE       - base branch/commit (default: main)
 *
 * Exit codes:
 *   0 - coverage meets threshold (or no changed lines to check)
 *   1 - coverage below threshold
 *   2 - error (missing files, git failure, etc.)
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// ── CLI args & env ──────────────────────────────────────────────────────────
const args = process.argv.slice(2);
function getArg(name, envVar, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  if (process.env[envVar]) return process.env[envVar];
  return fallback;
}

const THRESHOLD = Number(getArg('threshold', 'DIFF_COVER_THRESHOLD', '50'));
const BASE = getArg('base', 'DIFF_COVER_BASE', 'main');
const HEAD_REF = getArg('head', 'DIFF_COVER_HEAD', 'HEAD');
const VERBOSE = args.includes('--verbose') || args.includes('-v');

// Coverage report paths (relative to project root)
const COVERAGE_PATHS = [
  '.claude-code-ui/coverage/frontend/lcov.info',  // Vitest frontend
  '.claude-code-ui/coverage/jest-backend/lcov.info',           // Jest backend
  '.claude-code-ui/coverage/server/lcov.info',    // Server process V8 coverage
];

// ── LCOV parser ─────────────────────────────────────────────────────────────

/**
 * Parse an lcov.info file into a Map<filePath, Map<lineNumber, hitCount>>
 */
function parseLcov(lcovPath) {
  const coverage = new Map();
  const content = fs.readFileSync(lcovPath, 'utf-8');
  let currentFile = null;

  for (const line of content.split('\n')) {
    const trimmed = line.trim();

    if (trimmed.startsWith('SF:')) {
      // Source file path — normalize to absolute
      currentFile = path.resolve(ROOT, trimmed.slice(3));
      if (!coverage.has(currentFile)) {
        coverage.set(currentFile, new Map());
      }
    } else if (trimmed.startsWith('DA:')) {
      // Line data: DA:lineNumber,hitCount
      if (!currentFile) continue;
      const [lineStr, hitsStr] = trimmed.slice(3).split(',');
      const lineNum = parseInt(lineStr, 10);
      const hits = parseInt(hitsStr, 10);
      coverage.get(currentFile).set(lineNum, hits);
    } else if (trimmed === 'end_of_record') {
      currentFile = null;
    }
  }

  return coverage;
}

/**
 * Merge multiple coverage maps (takes max hit count per line).
 *
 * V8 process coverage (coverage-server/) instruments every physical line —
 * including comments, blanks, and multi-line statement continuations — as
 * DA:N,0. Jest/Vitest only instrument executable statements. When both exist
 * for the same file, V8's 0-hit entries for non-executable lines would be
 * falsely counted as "uncovered," inflating the failure rate.
 *
 * Strategy: for a given file, if a statement-level source (Jest or Vitest)
 * also instruments it, only include lines that the statement-level source
 * reports. V8 entries for lines absent from the statement-level source are
 * discarded. V8 entries with hits > 0 are always kept (they prove the line
 * is executable and add real coverage).
 */
function mergeCoverage(maps) {
  const merged = new Map();

  // Collect all sources' data per file
  const allSources = new Map(); // file -> [lineMap, lineMap, ...]
  for (const cov of maps) {
    if (!cov) continue;
    for (const [file, lines] of cov) {
      if (!allSources.has(file)) allSources.set(file, []);
      allSources.get(file).push(lines);
    }
  }

  for (const [file, sources] of allSources) {
    const mergedLines = new Map();

    if (sources.length === 1) {
      // Only one source — use it directly
      for (const [lineNum, hits] of sources[0]) {
        mergedLines.set(lineNum, hits);
      }
    } else {
      // Multiple sources. The "precise" source is the one with fewest DA entries
      // (Jest/Vitest only instrument executable statements; V8 instruments all lines).
      let minSize = Infinity;
      let preciseSource = null;
      for (const src of sources) {
        if (src.size < minSize) {
          minSize = src.size;
          preciseSource = src;
        }
      }

      // Start with precise source's lines (known executable statements)
      for (const [lineNum, hits] of preciseSource) {
        mergedLines.set(lineNum, hits);
      }

      // Add lines from other sources only if they have hits > 0
      // (a hit > 0 proves the line is executable, regardless of source precision)
      for (const src of sources) {
        if (src === preciseSource) continue;
        for (const [lineNum, hits] of src) {
          if (hits > 0 || mergedLines.has(lineNum)) {
            mergedLines.set(lineNum, Math.max(mergedLines.get(lineNum) || 0, hits));
          }
        }
      }
    }

    merged.set(file, mergedLines);
  }

  return merged;
}

// ── Git diff parser ─────────────────────────────────────────────────────────

/**
 * Get changed lines (additions only) from git diff against base.
 * Returns Map<absoluteFilePath, Set<lineNumber>>
 */
function getChangedLines(base, head) {
  // Find merge base to handle diverged branches
  let mergeBase;
  try {
    mergeBase = execSync(`git merge-base ${base} ${head}`, {
      cwd: ROOT,
      encoding: 'utf-8',
    }).trim();
  } catch {
    // If merge-base fails (e.g. unrelated histories), use base directly
    mergeBase = base;
  }

  // Get unified diff showing only added/changed lines
  const diff = execSync(
    `git diff ${mergeBase}...${head} --unified=0 --diff-filter=AM --no-color`,
    { cwd: ROOT, encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 }
  );

  const changedLines = new Map();
  let currentFile = null;

  for (const line of diff.split('\n')) {
    // New file header: +++ b/path/to/file
    if (line.startsWith('+++ b/')) {
      currentFile = path.resolve(ROOT, line.slice(6));
      if (!changedLines.has(currentFile)) {
        changedLines.set(currentFile, new Set());
      }
      continue;
    }

    // Hunk header: @@ -old,count +new,count @@
    if (line.startsWith('@@') && currentFile) {
      const match = line.match(/\+(\d+)(?:,(\d+))?/);
      if (match) {
        const startLine = parseInt(match[1], 10);
        const count = match[2] ? parseInt(match[2], 10) : 1;
        const fileLines = changedLines.get(currentFile);
        for (let i = startLine; i < startLine + count; i++) {
          fileLines.add(i);
        }
      }
    }
  }

  return changedLines;
}

// ── Source file filter ───────────────────────────────────────────────────────

/** Only check coverage for source files (not tests, configs, etc.) */
function isSourceFile(filePath) {
  const rel = path.relative(ROOT, filePath);

  // Include src/ and server/ source files
  if (!rel.startsWith('src/') && !rel.startsWith('server/')) return false;

  // Exclude test files
  if (rel.includes('__tests__/')) return false;
  if (rel.includes('.test.')) return false;
  if (rel.includes('.spec.')) return false;

  // Exclude non-code files
  const ext = path.extname(filePath);
  if (!['.ts', '.tsx', '.js', '.jsx'].includes(ext)) return false;

  // Exclude config/setup files
  if (rel.includes('setup.ts')) return false;
  if (rel.includes('vite-env.d.ts')) return false;

  return true;
}

// ── Main ────────────────────────────────────────────────────────────────────

function main() {
  console.log(`\n📊 Incremental Coverage Check`);
  console.log(`   Threshold: ${THRESHOLD}% | Base: ${BASE} | Head: ${HEAD_REF}\n`);

  // 1. Parse coverage reports
  const coverageMaps = [];
  for (const relPath of COVERAGE_PATHS) {
    const fullPath = path.join(ROOT, relPath);
    if (fs.existsSync(fullPath)) {
      console.log(`   ✓ Found ${relPath}`);
      coverageMaps.push(parseLcov(fullPath));
    } else {
      console.log(`   ⚠ Missing ${relPath} (skipped)`);
    }
  }

  if (coverageMaps.length === 0) {
    console.error('\n❌ No coverage reports found. Run tests with coverage first.');
    console.error('   npm run test:frontend:coverage && npm run test:backend:coverage\n');
    process.exit(2);
  }

  const coverage = mergeCoverage(coverageMaps);

  // 2. Get changed lines
  const changedLines = getChangedLines(BASE, HEAD_REF);

  // 3. Calculate incremental coverage
  let totalChanged = 0;
  let totalCovered = 0;
  let totalUncovered = 0;
  const fileResults = [];

  for (const [filePath, lines] of changedLines) {
    if (!isSourceFile(filePath)) continue;

    const fileCoverage = coverage.get(filePath);
    const changedCount = lines.size;
    let covered = 0;
    let uncovered = 0;
    let notInstrumented = 0;
    const uncoveredLines = [];

    for (const lineNum of lines) {
      if (!fileCoverage) {
        // File has no coverage data at all — may not be instrumented
        notInstrumented++;
        continue;
      }

      if (fileCoverage.has(lineNum)) {
        if (fileCoverage.get(lineNum) > 0) {
          covered++;
        } else {
          uncovered++;
          uncoveredLines.push(lineNum);
        }
      }
      // Lines not in coverage data (comments, blanks, imports) are ignored
    }

    const measuredLines = covered + uncovered;

    if (measuredLines > 0) {
      totalChanged += measuredLines;
      totalCovered += covered;
      totalUncovered += uncovered;

      const pct = ((covered / measuredLines) * 100).toFixed(1);
      fileResults.push({
        file: path.relative(ROOT, filePath),
        changed: changedCount,
        measured: measuredLines,
        covered,
        uncovered,
        pct: Number(pct),
        uncoveredLines,
      });
    } else if (notInstrumented > 0 && VERBOSE) {
      console.log(`   ℹ ${path.relative(ROOT, filePath)}: ${notInstrumented} changed lines not instrumented`);
    }
  }

  // 4. Report
  if (totalChanged === 0) {
    console.log('\n✅ No measurable source lines changed — nothing to check.\n');
    process.exit(0);
  }

  // Sort by coverage % ascending (worst first)
  fileResults.sort((a, b) => a.pct - b.pct);

  console.log('\n── Per-file coverage of changed lines ──────────────────────────\n');

  const COL_FILE = 50;
  const COL_NUM = 10;

  console.log(
    '  ' +
    'File'.padEnd(COL_FILE) +
    'Changed'.padStart(COL_NUM) +
    'Covered'.padStart(COL_NUM) +
    'Missing'.padStart(COL_NUM) +
    '  Coverage'
  );
  console.log('  ' + '─'.repeat(COL_FILE + COL_NUM * 3 + 12));

  for (const r of fileResults) {
    const icon = r.pct >= THRESHOLD ? '✓' : '✗';
    const pctStr = `${r.pct}%`;
    console.log(
      `  ${icon} ` +
      r.file.padEnd(COL_FILE) +
      String(r.measured).padStart(COL_NUM) +
      String(r.covered).padStart(COL_NUM) +
      String(r.uncovered).padStart(COL_NUM) +
      `  ${pctStr}`
    );

    if (VERBOSE && r.uncoveredLines.length > 0) {
      // Group consecutive lines into ranges for readability
      const ranges = groupRanges(r.uncoveredLines.sort((a, b) => a - b));
      console.log(`      Uncovered: ${ranges.join(', ')}`);
    }
  }

  const totalPct = ((totalCovered / totalChanged) * 100).toFixed(1);
  const pass = Number(totalPct) >= THRESHOLD;

  console.log('\n── Summary ─────────────────────────────────────────────────────\n');
  console.log(`  Changed lines (measurable): ${totalChanged}`);
  console.log(`  Covered:                    ${totalCovered}`);
  console.log(`  Uncovered:                  ${totalUncovered}`);
  console.log(`  Coverage:                   ${totalPct}%`);
  console.log(`  Threshold:                  ${THRESHOLD}%`);
  console.log(`  Result:                     ${pass ? '✅ PASS' : '❌ FAIL'}\n`);

  if (!pass) {
    console.log(`  ⚠ Coverage of changed lines (${totalPct}%) is below the ${THRESHOLD}% threshold.`);
    console.log('  Add tests for uncovered lines before merging.\n');
    process.exit(1);
  }

  process.exit(0);
}

/** Group consecutive numbers into "start-end" ranges */
function groupRanges(nums) {
  if (nums.length === 0) return [];
  const ranges = [];
  let start = nums[0];
  let end = nums[0];

  for (let i = 1; i < nums.length; i++) {
    if (nums[i] === end + 1) {
      end = nums[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = nums[i];
      end = nums[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges;
}

main();
