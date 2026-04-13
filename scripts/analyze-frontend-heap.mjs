#!/usr/bin/env node
/**
 * Chrome Heap Snapshot Analyzer - Streaming version
 * Handles large snapshots by streaming the nodes array instead of JSON.parse.
 */
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { stat } from 'fs/promises';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node analyze-heap.mjs <snapshot1> [snapshot2] [snapshot3]');
  process.exit(1);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Stream-parse a heapsnapshot file.
 * Strategy: read file as text, extract metadata JSON header,
 * then parse the nodes flat array as raw numbers.
 */
async function analyzeSnapshot(filePath) {
  const fileInfo = await stat(filePath);
  console.error(`Parsing ${filePath} (${formatBytes(fileInfo.size)})...`);

  // Read entire file as string but use Buffer to avoid V8 string limits
  const chunks = [];
  for await (const chunk of createReadStream(filePath)) {
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks);
  const text = buf.toString('utf8');
  // Free the buffer
  chunks.length = 0;

  // Extract metadata: everything between {"snapshot": and "nodes":[
  const metaStart = text.indexOf('"meta":{');
  const metaEnd = text.indexOf('},"node_count"');
  const nodeCountMatch = text.match(/"node_count":(\d+)/);
  const edgeCountMatch = text.match(/"edge_count":(\d+)/);

  // Extract node_types from metadata
  const nodeTypesMatch = text.match(/"node_types":\[\[([^\]]+)\]/);
  const nodeTypeNames = nodeTypesMatch[1].split(',').map(s => s.trim().replace(/"/g, ''));

  // Extract node_fields
  const nodeFieldsMatch = text.match(/"node_fields":\[([^\]]+)\]/);
  const nodeFields = nodeFieldsMatch[1].split(',').map(s => s.trim().replace(/"/g, ''));
  const fieldCount = nodeFields.length;

  const typeIdx = nodeFields.indexOf('type');
  const nameIdx = nodeFields.indexOf('name');
  const selfSizeIdx = nodeFields.indexOf('self_size');
  const idIdx = nodeFields.indexOf('id');

  const nodeCount = parseInt(nodeCountMatch[1]);
  const edgeCount = parseInt(edgeCountMatch[1]);

  console.error(`  Nodes: ${nodeCount.toLocaleString()}, Edges: ${edgeCount.toLocaleString()}, Fields: ${fieldCount}`);

  // Extract strings array - find its position
  // Format: ..."strings":["str0","str1",...]}\n
  const stringsStart = text.lastIndexOf('"strings":[');
  const stringsArrayStart = stringsStart + '"strings":['.length;

  // Parse strings into array - these are needed for node names
  // Only parse first N strings (names are usually early)
  console.error('  Parsing strings...');
  const strings = [];
  let sPos = stringsArrayStart;
  const textLen = text.length;

  while (sPos < textLen) {
    // Skip whitespace
    while (sPos < textLen && (text[sPos] === ' ' || text[sPos] === '\n' || text[sPos] === '\r' || text[sPos] === ',')) sPos++;

    if (text[sPos] === ']') break;

    if (text[sPos] === '"') {
      // Find end of string, handling escapes
      let end = sPos + 1;
      while (end < textLen) {
        if (text[end] === '\\') {
          end += 2; // skip escaped char
        } else if (text[end] === '"') {
          break;
        } else {
          end++;
        }
      }
      const raw = text.substring(sPos + 1, end);
      // Simple unescape
      strings.push(raw.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
      sPos = end + 1;
    } else {
      // shouldn't happen
      sPos++;
    }
  }
  console.error(`  Strings: ${strings.length.toLocaleString()}`);

  // Extract nodes array - find its position
  const nodesStart = text.indexOf('"nodes":[');
  const nodesArrayStart = nodesStart + '"nodes":['.length;

  // Parse nodes as raw numbers using a fast scan
  console.error('  Parsing nodes...');
  const byConstructor = new Map();
  const largeStrings = [];
  let totalSelfSize = 0;
  let nodesParsed = 0;
  let fieldBuf = new Array(fieldCount);
  let fieldIdx = 0;
  let numStart = -1;
  let pos = nodesArrayStart;

  while (pos < textLen && nodesParsed < nodeCount) {
    const ch = text.charCodeAt(pos);

    if (ch >= 48 && ch <= 57) { // digit
      if (numStart === -1) numStart = pos;
      pos++;
      continue;
    }

    if (numStart !== -1) {
      // end of number
      fieldBuf[fieldIdx] = parseInt(text.substring(numStart, pos));
      numStart = -1;
      fieldIdx++;

      if (fieldIdx === fieldCount) {
        // Process complete node
        const typeId = fieldBuf[typeIdx];
        const nameId = fieldBuf[nameIdx];
        const selfSize = fieldBuf[selfSizeIdx];

        const typeName = nodeTypeNames[typeId] || `type_${typeId}`;
        const name = nameId < strings.length ? strings[nameId] : '';

        let key;
        if (typeName === 'object') key = name || '(anonymous object)';
        else if (typeName === 'string') key = '(string)';
        else if (typeName === 'array') key = name || '(array)';
        else if (typeName === 'closure') key = `closure: ${name || '(anonymous)'}`;
        else if (typeName === 'concatenated string') key = '(concatenated string)';
        else if (typeName === 'sliced string') key = '(sliced string)';
        else if (typeName === 'code') key = '(compiled code)';
        else if (typeName === 'hidden') key = `hidden: ${name || '(unnamed)'}`;
        else if (typeName === 'native') key = `native: ${name || '(unnamed)'}`;
        else key = `${typeName}: ${name || '(unnamed)'}`;

        const entry = byConstructor.get(key);
        if (entry) {
          entry.count++;
          entry.selfSize += selfSize;
        } else {
          byConstructor.set(key, { count: 1, selfSize });
        }

        // Track large strings
        if (typeName === 'string' && selfSize > 50 * 1024) {
          const strPreview = nameId < strings.length ? strings[nameId].substring(0, 120).replace(/\n/g, '\\n') : '?';
          largeStrings.push({ size: selfSize, preview: strPreview });
        }

        totalSelfSize += selfSize;
        nodesParsed++;
        fieldIdx = 0;
      }
    }

    if (text[pos] === ']') break; // end of nodes array
    pos++;
  }

  console.error(`  Parsed ${nodesParsed.toLocaleString()} nodes`);

  // Sort by self size
  const sorted = [...byConstructor.entries()]
    .sort((a, b) => b[1].selfSize - a[1].selfSize)
    .slice(0, 30);

  largeStrings.sort((a, b) => b.size - a.size);

  const stringEntry = byConstructor.get('(string)');
  const concatEntry = byConstructor.get('(concatenated string)');

  return {
    filePath,
    nodeCount: nodesParsed,
    edgeCount,
    topConstructors: sorted,
    largeStrings: largeStrings.slice(0, 15),
    summary: {
      totalSelfSize,
      totalNodes: nodesParsed,
      stringCount: (stringEntry?.count || 0) + (concatEntry?.count || 0),
      stringSize: (stringEntry?.selfSize || 0) + (concatEntry?.selfSize || 0),
    },
  };
}

// Analyze all snapshots
const results = [];
for (const f of files) {
  try {
    const r = await analyzeSnapshot(f);
    results.push(r);
  } catch (err) {
    console.error(`Failed to parse ${f}: ${err.message}`);
    console.error(err.stack);
  }
}

// Print results
const labels = [
  'Baseline (no long session)',
  'After switching away from long session',
  'During long session load',
];

for (let ri = 0; ri < results.length; ri++) {
  const r = results[ri];
  const label = labels[ri] || `Snapshot ${ri + 1}`;

  console.log(`\n${'='.repeat(80)}`);
  console.log(`Snapshot ${ri + 1}: ${label}`);
  console.log(`File: ${r.filePath.split('/').pop()}`);
  console.log(`Total nodes: ${r.summary.totalNodes.toLocaleString()}`);
  console.log(`Total self size: ${formatBytes(r.summary.totalSelfSize)}`);
  console.log(`Strings: ${r.summary.stringCount.toLocaleString()} objects, ${formatBytes(r.summary.stringSize)}`);
  console.log(`${'='.repeat(80)}`);

  console.log(`\nTop 30 by self size:`);
  console.log(`${'Constructor/Type'.padEnd(55)} ${'Count'.padStart(10)} ${'Self Size'.padStart(12)}`);
  console.log(`${'-'.repeat(55)} ${'-'.repeat(10)} ${'-'.repeat(12)}`);
  for (const [key, val] of r.topConstructors) {
    console.log(`${key.substring(0, 55).padEnd(55)} ${val.count.toString().padStart(10)} ${formatBytes(val.selfSize).padStart(12)}`);
  }

  if (r.largeStrings.length > 0) {
    console.log(`\nLarge strings (>50KB):`);
    for (const s of r.largeStrings.slice(0, 10)) {
      console.log(`  ${formatBytes(s.size).padStart(10)}: ${s.preview.substring(0, 80)}...`);
    }
  }
}

// Comparison
if (results.length >= 2) {
  console.log(`\n${'='.repeat(80)}`);
  console.log(`COMPARISON`);
  console.log(`${'='.repeat(80)}`);

  for (let i = 1; i < results.length; i++) {
    const base = results[0];
    const curr = results[i];
    const label = labels[i] || `Snapshot ${i + 1}`;

    const sizeDiff = curr.summary.totalSelfSize - base.summary.totalSelfSize;
    const nodeDiff = curr.summary.totalNodes - base.summary.totalNodes;
    const strDiff = curr.summary.stringSize - base.summary.stringSize;

    console.log(`\n--- ${label} vs Baseline ---`);
    console.log(`  Nodes: ${base.summary.totalNodes.toLocaleString()} -> ${curr.summary.totalNodes.toLocaleString()} (${nodeDiff >= 0 ? '+' : ''}${nodeDiff.toLocaleString()})`);
    console.log(`  Self size: ${formatBytes(base.summary.totalSelfSize)} -> ${formatBytes(curr.summary.totalSelfSize)} (${sizeDiff >= 0 ? '+' : ''}${formatBytes(Math.abs(sizeDiff))})`);
    console.log(`  Strings: ${formatBytes(base.summary.stringSize)} -> ${formatBytes(curr.summary.stringSize)} (${strDiff >= 0 ? '+' : ''}${formatBytes(Math.abs(strDiff))})`);

    // Find biggest growth categories
    const baseMap = new Map(base.topConstructors);
    const currFullMap = new Map(curr.topConstructors);
    const growthEntries = [];

    for (const [key, val] of currFullMap) {
      const baseVal = baseMap.get(key);
      const baseSelfSize = baseVal?.selfSize || 0;
      const diff = val.selfSize - baseSelfSize;
      if (diff > 100 * 1024) { // only show > 100KB growth
        growthEntries.push({
          key,
          diff,
          currSize: val.selfSize,
          currCount: val.count,
          baseCount: baseVal?.count || 0,
        });
      }
    }
    growthEntries.sort((a, b) => b.diff - a.diff);

    if (growthEntries.length > 0) {
      console.log(`\n  Top growth categories (>100KB):`);
      console.log(`  ${'Category'.padEnd(50)} ${'Growth'.padStart(12)} ${'Count delta'.padStart(12)}`);
      console.log(`  ${'-'.repeat(50)} ${'-'.repeat(12)} ${'-'.repeat(12)}`);
      for (const g of growthEntries.slice(0, 20)) {
        const countDiff = g.currCount - g.baseCount;
        console.log(`  ${g.key.substring(0, 50).padEnd(50)} ${('+' + formatBytes(g.diff)).padStart(12)} ${(countDiff >= 0 ? '+' : '') + countDiff.toLocaleString()}`);
      }
    }
  }
}
