#!/usr/bin/env node
/**
 * Hierarchical DOM Comparison Tool
 * Compares two DOM structures level by level to identify visual regressions
 *
 * Usage: node compare-dom.js <baseline.json> <refactoring.json> [output.md]
 */

const fs = require('fs');
const path = require('path');

// Configuration
const IGNORE_CLASSES = [
  'hover:', 'focus:', 'active:', // state classes
  'group-hover:', 'peer-',
  'animate-', 'transition-',
  '[object SVGAnimatedString]' // SVG class serialization artifact
];

const IGNORE_STYLE_PROPS = [
  'width', 'height' // These vary by content, ignore unless drastically different
];

function normalizeClass(cls) {
  if (!cls) return '';
  // Remove dynamic/state classes and sort for comparison
  return cls.split(/\s+/)
    .filter(c => !IGNORE_CLASSES.some(ignore => c.includes(ignore)))
    .sort()
    .join(' ');
}

function compareStyles(style1, style2) {
  const diffs = [];
  const allKeys = new Set([...Object.keys(style1 || {}), ...Object.keys(style2 || {})]);

  for (const key of allKeys) {
    if (IGNORE_STYLE_PROPS.includes(key)) continue;

    const v1 = style1?.[key] || '';
    const v2 = style2?.[key] || '';

    if (v1 !== v2) {
      diffs.push({ property: key, baseline: v1, refactoring: v2 });
    }
  }

  return diffs;
}

function getNodeSignature(node) {
  if (!node) return null;
  return `${node.tag}#${node.id || ''}[${normalizeClass(node.class)}]`;
}

function compareNodes(baseline, refactoring, path = '', differences = [], level = 0) {
  const currentPath = path || 'root';

  // Handle null cases
  if (!baseline && !refactoring) return;

  if (!baseline) {
    differences.push({
      level,
      path: currentPath,
      type: 'ADDED_IN_REFACTORING',
      node: getNodeSignature(refactoring)
    });
    return;
  }

  if (!refactoring) {
    differences.push({
      level,
      path: currentPath,
      type: 'REMOVED_IN_REFACTORING',
      node: getNodeSignature(baseline)
    });
    return;
  }

  // Compare tag
  if (baseline.tag !== refactoring.tag) {
    differences.push({
      level,
      path: currentPath,
      type: 'TAG_CHANGED',
      baseline: baseline.tag,
      refactoring: refactoring.tag
    });
  }

  // Compare classes
  const baselineClass = normalizeClass(baseline.class);
  const refactoringClass = normalizeClass(refactoring.class);

  if (baselineClass !== refactoringClass) {
    // Find specific class differences
    const baselineClasses = new Set(baselineClass.split(/\s+/).filter(Boolean));
    const refactoringClasses = new Set(refactoringClass.split(/\s+/).filter(Boolean));

    const removed = [...baselineClasses].filter(c => !refactoringClasses.has(c));
    const added = [...refactoringClasses].filter(c => !baselineClasses.has(c));

    if (removed.length > 0 || added.length > 0) {
      differences.push({
        level,
        path: currentPath,
        type: 'CLASS_CHANGED',
        removed: removed.length > 0 ? removed : undefined,
        added: added.length > 0 ? added : undefined
      });
    }
  }

  // Compare styles
  const styleDiffs = compareStyles(baseline.styles, refactoring.styles);
  if (styleDiffs.length > 0) {
    differences.push({
      level,
      path: currentPath,
      type: 'STYLE_CHANGED',
      tag: baseline.tag,
      class: baseline.class?.substring(0, 50),
      changes: styleDiffs
    });
  }

  // Compare child count
  if (baseline.childCount !== refactoring.childCount) {
    differences.push({
      level,
      path: currentPath,
      type: 'CHILD_COUNT_CHANGED',
      baseline: baseline.childCount,
      refactoring: refactoring.childCount,
      tag: baseline.tag,
      class: baseline.class?.substring(0, 50)
    });
  }

  // Recursively compare children
  const maxChildren = Math.max(
    baseline.children?.length || 0,
    refactoring.children?.length || 0
  );

  for (let i = 0; i < maxChildren; i++) {
    const childPath = `${currentPath} > ${baseline.tag || refactoring.tag}[${i}]`;
    compareNodes(
      baseline.children?.[i],
      refactoring.children?.[i],
      childPath,
      differences,
      level + 1
    );
  }

  return differences;
}

function generateReport(differences) {
  const report = [];

  report.push('# DOM Comparison Report');
  report.push('');
  report.push(`Generated: ${new Date().toISOString()}`);
  report.push('');
  report.push(`Total differences found: ${differences.length}`);
  report.push('');

  // Group by level
  const byLevel = {};
  for (const diff of differences) {
    if (!byLevel[diff.level]) byLevel[diff.level] = [];
    byLevel[diff.level].push(diff);
  }

  // Group by type
  const byType = {};
  for (const diff of differences) {
    if (!byType[diff.type]) byType[diff.type] = [];
    byType[diff.type].push(diff);
  }

  report.push('## Summary by Type');
  report.push('');
  for (const [type, diffs] of Object.entries(byType)) {
    report.push(`- **${type}**: ${diffs.length} occurrences`);
  }
  report.push('');

  report.push('## Summary by Level');
  report.push('');
  for (const [level, diffs] of Object.entries(byLevel).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    report.push(`- **Level ${level}**: ${diffs.length} differences`);
  }
  report.push('');

  // Detail sections
  report.push('## Critical Differences (Visual Impact)');
  report.push('');

  const criticalTypes = ['STYLE_CHANGED', 'CLASS_CHANGED', 'TAG_CHANGED'];
  const criticalDiffs = differences.filter(d => criticalTypes.includes(d.type));

  // Limit to first 100 for readability
  const displayDiffs = criticalDiffs.slice(0, 100);

  for (const diff of displayDiffs) {
    report.push(`### ${diff.type} at Level ${diff.level}`);
    report.push(`**Path**: \`${diff.path}\``);

    if (diff.type === 'STYLE_CHANGED') {
      report.push('| Property | Baseline | Refactoring |');
      report.push('|----------|----------|-------------|');
      for (const change of diff.changes || []) {
        report.push(`| ${change.property} | ${change.baseline} | ${change.refactoring} |`);
      }
    } else if (diff.type === 'CLASS_CHANGED') {
      if (diff.removed?.length) report.push(`- Removed: \`${diff.removed.join(', ')}\``);
      if (diff.added?.length) report.push(`- Added: \`${diff.added.join(', ')}\``);
    } else {
      report.push(`- Baseline: ${diff.baseline}`);
      report.push(`- Refactoring: ${diff.refactoring}`);
    }
    report.push('');
  }

  if (criticalDiffs.length > 100) {
    report.push(`... and ${criticalDiffs.length - 100} more critical differences`);
  }

  report.push('## Structural Differences');
  report.push('');

  const structuralTypes = ['ADDED_IN_REFACTORING', 'REMOVED_IN_REFACTORING', 'CHILD_COUNT_CHANGED'];
  const structuralDiffs = differences.filter(d => structuralTypes.includes(d.type)).slice(0, 50);

  for (const diff of structuralDiffs) {
    report.push(`- **${diff.type}** at \`${diff.path}\``);
    if (diff.node) report.push(`  - Node: ${diff.node}`);
    if (diff.baseline !== undefined && diff.refactoring !== undefined) {
      report.push(`  - Baseline: ${diff.baseline}, Refactoring: ${diff.refactoring}`);
    }
  }

  return report.join('\n');
}

// Export for JSON output
function generateJSON(differences) {
  const byType = {};
  for (const diff of differences) {
    if (!byType[diff.type]) byType[diff.type] = [];
    byType[diff.type].push(diff);
  }

  return {
    generated: new Date().toISOString(),
    totalDifferences: differences.length,
    summary: {
      byType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, v.length]))
    },
    differences
  };
}

// Main execution
function main() {
  const args = process.argv.slice(2);

  if (args.length < 2) {
    console.log('Usage: node compare-dom.js <baseline.json> <refactoring.json> [output.md]');
    console.log('');
    console.log('Options:');
    console.log('  --json    Output JSON instead of Markdown');
    process.exit(1);
  }

  const jsonOutput = args.includes('--json');
  const filteredArgs = args.filter(a => !a.startsWith('--'));
  const [baselineFile, refactoringFile, outputFile] = filteredArgs;

  const defaultOutput = jsonOutput ? '/tmp/dom-diff-report.json' : '/tmp/dom-diff-report.md';

  console.log('Loading baseline DOM...');
  const baselineRaw = fs.readFileSync(baselineFile, 'utf8');
  const baseline = JSON.parse(JSON.parse(baselineRaw)); // Double parse due to string escaping

  console.log('Loading refactoring DOM...');
  const refactoringRaw = fs.readFileSync(refactoringFile, 'utf8');
  const refactoring = JSON.parse(JSON.parse(refactoringRaw));

  console.log('Comparing DOM structures...');
  const differences = compareNodes(baseline, refactoring);

  console.log(`Found ${differences.length} differences`);

  console.log('Generating report...');

  const output = jsonOutput ? JSON.stringify(generateJSON(differences), null, 2) : generateReport(differences);
  const finalOutputFile = outputFile || defaultOutput;

  fs.writeFileSync(finalOutputFile, output);
  console.log(`Report saved to ${finalOutputFile}`);

  // Also output summary to console
  console.log('\n--- Quick Summary ---');
  const byType = {};
  for (const diff of differences) {
    byType[diff.type] = (byType[diff.type] || 0) + 1;
  }
  for (const [type, count] of Object.entries(byType)) {
    console.log(`${type}: ${count}`);
  }
}

main();
