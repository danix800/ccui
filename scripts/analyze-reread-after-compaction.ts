#!/usr/bin/env npx tsx
/**
 * Analyze Post-Compaction File Re-read Rate
 *
 * Measures the "information loss" side-effect of microcompact (L0) by detecting
 * how often files read before a compaction boundary are re-read after it.
 *
 * A high re-read rate suggests the model lost context and needs to re-fetch
 * information that was already available before compaction.
 *
 * Usage: npx tsx scripts/analyze-reread-after-compaction.ts [--window N] [--verbose]
 *
 *   --window N   Number of turns after compaction to check for re-reads (default: 10)
 *   --verbose    Print per-session details
 */

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import os from 'os';

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const windowIdx = args.indexOf('--window');
const POST_COMPACTION_WINDOW = windowIdx >= 0 ? parseInt(args[windowIdx + 1], 10) || 10 : 10;

// ── Types ─────────────────────────────────────────────────────────────────

interface FileReadEvent {
  turnIndex: number;
  filePath: string;
  toolName: string; // Read, Glob, Grep
  offset?: number;
  limit?: number;
  /** Unique key for fragment-level comparison: "path@offset:limit" or "path" for full reads */
  fragmentKey: string;
}

interface CompactionBoundary {
  turnIndex: number;     // turn count at the point of compaction
  preTokens: number | null;
  timestamp: string;     // ISO timestamp of the compaction event
  // fragment keys read in the segment BEFORE this compaction
  preReads: Set<string>;
  // file reads in the window AFTER this compaction
  postReads: FileReadEvent[];
  // exact-fragment re-reads: fragmentKeys in both pre and post
  reReads: string[];
  // file-level re-reads (same file, possibly different fragment)
  fileReReads: string[];
}

interface SessionAnalysis {
  sessionId: string;
  jsonlPath: string;
  totalTurns: number;
  totalFileReads: number;
  compactions: CompactionBoundary[];
}

// ── Helpers ───────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function findSessionJsonlFiles(): string[] {
  const claudeDir = path.join(os.homedir(), '.claude', 'projects');
  const files: string[] = [];

  if (!fs.existsSync(claudeDir)) return files;

  const projects = fs.readdirSync(claudeDir, { withFileTypes: true });
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const projectDir = path.join(claudeDir, project.name);
    const entries = fs.readdirSync(projectDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(projectDir, entry.name));
      }
    }
  }
  return files;
}

function makeFragmentKey(filePath: string, offset?: number, limit?: number): string {
  if (offset != null || limit != null) {
    return `${filePath}@${offset ?? 0}:${limit ?? 'full'}`;
  }
  return filePath;
}

function extractFileReads(message: Record<string, unknown>): { filePath: string; toolName: string; offset?: number; limit?: number; fragmentKey: string }[] {
  const reads: { filePath: string; toolName: string; offset?: number; limit?: number; fragmentKey: string }[] = [];
  if (!Array.isArray(message.content)) return reads;

  for (const block of message.content as unknown[]) {
    if (!isRecord(block) || block.type !== 'tool_use') continue;

    const toolName = typeof block.name === 'string' ? block.name : '';
    const input = isRecord(block.input) ? block.input : null;
    if (!input) continue;

    if (toolName === 'Read' && typeof input.file_path === 'string') {
      const offset = typeof input.offset === 'number' ? input.offset : undefined;
      const limit = typeof input.limit === 'number' ? input.limit : undefined;
      reads.push({ filePath: input.file_path, toolName, offset, limit, fragmentKey: makeFragmentKey(input.file_path, offset, limit) });
    } else if (toolName === 'Grep' && typeof input.path === 'string') {
      // Grep same path + same pattern = same search; different pattern = different search
      const pattern = typeof input.pattern === 'string' ? input.pattern : '';
      const key = `grep:${input.path}:${pattern}`;
      reads.push({ filePath: input.path, toolName, fragmentKey: key });
    } else if (toolName === 'Glob' && typeof input.path === 'string') {
      const pattern = typeof input.pattern === 'string' ? input.pattern : '';
      const key = `glob:${input.path}:${pattern}`;
      reads.push({ filePath: input.path, toolName, fragmentKey: key });
    }
  }
  return reads;
}

// ── Parse a single session ────────────────────────────────────────────────

async function analyzeSession(jsonlFile: string): Promise<SessionAnalysis | null> {
  if (!fs.existsSync(jsonlFile)) return null;

  const sessionId = path.basename(jsonlFile, '.jsonl');

  // First pass: collect all events in order
  const allFileReads: FileReadEvent[] = [];
  const compactionTurns: { turnIndex: number; preTokens: number | null; timestamp: string }[] = [];
  let turnIndex = 0;

  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlFile),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;
    let entry: unknown;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!isRecord(entry)) continue;

    const entryTimestamp = typeof entry.timestamp === 'string' ? entry.timestamp : '';

    // Compaction boundary
    if (entry.isCompactSummary === true) {
      const preTokens = isRecord(entry.compactMetadata) && typeof entry.compactMetadata.preTokens === 'number'
        ? entry.compactMetadata.preTokens : null;
      compactionTurns.push({ turnIndex, preTokens, timestamp: entryTimestamp });
    }

    // Assistant message with tool calls
    if (entry.type === 'assistant') {
      const message = isRecord(entry.message) ? entry.message : null;
      if (!message) continue;

      const reads = extractFileReads(message);
      for (const r of reads) {
        allFileReads.push({ turnIndex, filePath: r.filePath, toolName: r.toolName, offset: r.offset, limit: r.limit, fragmentKey: r.fragmentKey });
      }

      // Count turns (only assistant messages with usage = a turn)
      const usage = message && isRecord(message.usage) ? message.usage : null;
      if (usage) turnIndex++;
    }
  }

  if (compactionTurns.length === 0) return null;

  // Second pass: for each compaction, find pre-reads and post-reads
  const compactions: CompactionBoundary[] = [];

  for (let i = 0; i < compactionTurns.length; i++) {
    const ct = compactionTurns[i];
    const prevCompactionTurn = i > 0 ? compactionTurns[i - 1].turnIndex : 0;

    // Pre-reads: fragment keys read in the segment before this compaction
    const preReads = new Set<string>();
    const preFiles = new Set<string>();
    for (const fr of allFileReads) {
      if (fr.turnIndex >= prevCompactionTurn && fr.turnIndex < ct.turnIndex) {
        preReads.add(fr.fragmentKey);
        preFiles.add(fr.filePath);
      }
    }

    // Post-reads: file reads in the window after compaction
    const postReads: FileReadEvent[] = [];
    for (const fr of allFileReads) {
      if (fr.turnIndex >= ct.turnIndex && fr.turnIndex < ct.turnIndex + POST_COMPACTION_WINDOW) {
        postReads.push(fr);
      }
    }

    // Exact fragment re-reads: same file + same offset/limit
    const postFragmentKeys = new Set(postReads.map(r => r.fragmentKey));
    const reReads = [...postFragmentKeys].filter(fk => preReads.has(fk));

    // File-level re-reads: same file path, possibly different fragment
    const postFilePaths = new Set(postReads.map(r => r.filePath));
    const fileReReads = [...postFilePaths].filter(fp => preFiles.has(fp));

    compactions.push({
      turnIndex: ct.turnIndex,
      preTokens: ct.preTokens,
      timestamp: ct.timestamp,
      preReads,
      postReads,
      reReads,
      fileReReads,
    });
  }

  return {
    sessionId,
    jsonlPath: jsonlFile,
    totalTurns: turnIndex,
    totalFileReads: allFileReads.length,
    compactions,
  };
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  console.log(`Post-Compaction File Re-read Analysis`);
  console.log(`Window: ${POST_COMPACTION_WINDOW} turns after each compaction`);
  console.log('─'.repeat(60));

  const files = findSessionJsonlFiles();
  console.log(`Found ${files.length} JSONL files\n`);

  let totalCompactions = 0;
  let totalReReads = 0;
  let totalFileReReads = 0;
  let totalPostReads = 0;
  let totalPreFiles = 0;
  const sessionResults: SessionAnalysis[] = [];

  for (const f of files) {
    const result = await analyzeSession(f);
    if (!result) continue;
    sessionResults.push(result);

    for (const c of result.compactions) {
      totalCompactions++;
      totalReReads += c.reReads.length;
      totalFileReReads += c.fileReReads.length;
      totalPostReads += new Set(c.postReads.map(r => r.fragmentKey)).size;
      totalPreFiles += c.preReads.size;
    }
  }

  // ── Summary ──
  console.log('═══ SUMMARY ═══');
  console.log(`Sessions with compaction: ${sessionResults.length}`);
  console.log(`Total compaction events:  ${totalCompactions}`);
  console.log(`Total unique pre-read fragments:  ${totalPreFiles}`);
  console.log(`Total unique post-read fragments: ${totalPostReads}`);
  console.log(`Total exact re-reads (same file+offset+limit): ${totalReReads}`);
  console.log(`Total file-level re-reads (same file, any fragment): ${totalFileReReads}`);
  console.log();

  if (totalPostReads > 0) {
    const exactRate = (totalReReads / totalPostReads * 100).toFixed(1);
    const fileRate = (totalFileReReads / totalPostReads * 100).toFixed(1);
    console.log(`Exact re-read rate (same fragment): ${exactRate}%`);
    console.log(`File re-read rate  (same file):     ${fileRate}%`);
  }
  if (totalPreFiles > 0) {
    const exactRecovery = (totalReReads / totalPreFiles * 100).toFixed(1);
    const fileRecovery = (totalFileReReads / totalPreFiles * 100).toFixed(1);
    console.log(`Exact recovery rate: ${exactRecovery}%`);
    console.log(`File recovery rate:  ${fileRecovery}%`);
  }

  // ── Per-compaction breakdown ──
  console.log('\n═══ PER-COMPACTION BREAKDOWN ═══');
  console.log(
    'session'.padEnd(20) +
    'compact#'.padStart(8) +
    'turn'.padStart(8) +
    'pre-frags'.padStart(10) +
    'post-frags'.padStart(11) +
    'exact-re'.padStart(9) +
    'file-re'.padStart(8) +
    'exact%'.padStart(8) +
    'file%'.padStart(8)
  );
  console.log('─'.repeat(90));

  for (const s of sessionResults) {
    for (let i = 0; i < s.compactions.length; i++) {
      const c = s.compactions[i];
      const postUnique = new Set(c.postReads.map(r => r.fragmentKey)).size;
      const exactRate = postUnique > 0 ? (c.reReads.length / postUnique * 100).toFixed(0) + '%' : '—';
      const fileRate = postUnique > 0 ? (c.fileReReads.length / postUnique * 100).toFixed(0) + '%' : '—';
      console.log(
        s.sessionId.slice(0, 19).padEnd(20) +
        String(i).padStart(8) +
        String(c.turnIndex).padStart(8) +
        String(c.preReads.size).padStart(10) +
        String(postUnique).padStart(11) +
        String(c.reReads.length).padStart(9) +
        String(c.fileReReads.length).padStart(8) +
        exactRate.padStart(8) +
        fileRate.padStart(8)
      );
    }
  }

  // ── L0 Before/After comparison ──
  // L0 microcompact was merged on 2026-04-27
  const L0_CUTOFF = '2026-04-27T00:00:00';

  interface PeriodStats {
    label: string;
    compactions: number;
    preFrags: number;
    postFrags: number;
    exactReReads: number;
    fileReReads: number;
    compactionsWithPostReads: number;
    compactionsWithExactReReads: number;
    compactionsWithFileReReads: number;
  }

  const preL0: PeriodStats = { label: 'Pre-L0 (before 04-27)', compactions: 0, preFrags: 0, postFrags: 0, exactReReads: 0, fileReReads: 0, compactionsWithPostReads: 0, compactionsWithExactReReads: 0, compactionsWithFileReReads: 0 };
  const postL0: PeriodStats = { label: 'Post-L0 (04-27+)', compactions: 0, preFrags: 0, postFrags: 0, exactReReads: 0, fileReReads: 0, compactionsWithPostReads: 0, compactionsWithExactReReads: 0, compactionsWithFileReReads: 0 };

  for (const s of sessionResults) {
    for (const c of s.compactions) {
      const bucket = c.timestamp < L0_CUTOFF ? preL0 : postL0;
      const postUnique = new Set(c.postReads.map(r => r.fragmentKey)).size;
      bucket.compactions++;
      bucket.preFrags += c.preReads.size;
      bucket.postFrags += postUnique;
      bucket.exactReReads += c.reReads.length;
      bucket.fileReReads += c.fileReReads.length;
      if (postUnique > 0) bucket.compactionsWithPostReads++;
      if (c.reReads.length > 0) bucket.compactionsWithExactReReads++;
      if (c.fileReReads.length > 0) bucket.compactionsWithFileReReads++;
    }
  }

  console.log('\n═══ L0 BEFORE / AFTER COMPARISON ═══');
  console.log(
    'period'.padEnd(26) +
    'compacts'.padStart(9) +
    'pre-frag'.padStart(9) +
    'post-frag'.padStart(10) +
    'exact-re'.padStart(9) +
    'file-re'.padStart(8) +
    'exact%'.padStart(8) +
    'file%'.padStart(8) +
    'has-post%'.padStart(10) +
    'has-exact%'.padStart(11)
  );
  console.log('─'.repeat(108));

  for (const p of [preL0, postL0]) {
    const exactPct = p.postFrags > 0 ? (p.exactReReads / p.postFrags * 100).toFixed(1) : '—';
    const filePct = p.postFrags > 0 ? (p.fileReReads / p.postFrags * 100).toFixed(1) : '—';
    const hasPostPct = p.compactions > 0 ? (p.compactionsWithPostReads / p.compactions * 100).toFixed(0) : '—';
    const hasExactPct = p.compactions > 0 ? (p.compactionsWithExactReReads / p.compactions * 100).toFixed(0) : '—';
    console.log(
      p.label.padEnd(26) +
      String(p.compactions).padStart(9) +
      String(p.preFrags).padStart(9) +
      String(p.postFrags).padStart(10) +
      String(p.exactReReads).padStart(9) +
      String(p.fileReReads).padStart(8) +
      (exactPct + '%').padStart(8) +
      (filePct + '%').padStart(8) +
      (hasPostPct + '%').padStart(10) +
      (hasExactPct + '%').padStart(11)
    );
  }

  console.log();
  console.log('exact%     = exact fragment re-reads / unique post-read fragments (same file+offset+limit)');
  console.log('file%      = file-level re-reads / unique post-read fragments     (same file, any fragment)');
  console.log('has-post%  = compactions that had any post-read');
  console.log('has-exact% = compactions that had any exact fragment re-read');

  // ── Top re-read files (exact fragment level) ──
  const fragmentRereadCount = new Map<string, number>();
  const fileRereadCount = new Map<string, number>();
  for (const s of sessionResults) {
    for (const c of s.compactions) {
      for (const fk of c.reReads) {
        fragmentRereadCount.set(fk, (fragmentRereadCount.get(fk) || 0) + 1);
      }
      for (const fp of c.fileReReads) {
        fileRereadCount.set(fp, (fileRereadCount.get(fp) || 0) + 1);
      }
    }
  }

  if (fragmentRereadCount.size > 0) {
    console.log('\n═══ TOP EXACT FRAGMENT RE-READS ═══');
    const sorted = [...fragmentRereadCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
    for (const [fk, count] of sorted) {
      console.log(`  ${String(count).padStart(3)}x  ${fk}`);
    }
  }

  if (fileRereadCount.size > 0) {
    console.log('\n═══ TOP FILE-LEVEL RE-READS (same file, any fragment) ═══');
    const sorted = [...fileRereadCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
    for (const [fp, count] of sorted) {
      console.log(`  ${String(count).padStart(3)}x  ${fp}`);
    }
  }

  // ── Verbose per-session detail ──
  if (verbose) {
    console.log('\n═══ VERBOSE: PER-SESSION DETAIL ═══');
    for (const s of sessionResults) {
      console.log(`\n${s.sessionId} (${s.totalTurns} turns, ${s.totalFileReads} file reads)`);
      for (let i = 0; i < s.compactions.length; i++) {
        const c = s.compactions[i];
        console.log(`  Compaction #${i} at turn ${c.turnIndex}:`);
        if (c.reReads.length > 0) {
          console.log(`    Re-read files:`);
          for (const fp of c.reReads) {
            console.log(`      - ${fp}`);
          }
        } else {
          console.log(`    No re-reads`);
        }
      }
    }
  }
}

main().catch(console.error);
