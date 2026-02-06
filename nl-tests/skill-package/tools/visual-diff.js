#!/usr/bin/env node

/**
 * Visual Regression Testing Tool
 *
 * A standalone visual comparison tool using pixelmatch for pixel-level comparison.
 * Part of the nl-e2e-testing skill for Claude Code.
 *
 * Usage:
 *   node visual-diff.js --baseline <baseline.png> --current <current.png> [options]
 *
 * Returns:
 *   0 - Images match (difference within threshold)
 *   1 - Images don't match (difference exceeds threshold)
 *   2 - Error (file not found, format not supported, etc.)
 */

import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Default configuration
const DEFAULT_CONFIG = {
  threshold: 0.1,        // Difference threshold (0-1), maps to pixel sensitivity
  diffColor: [255, 0, 0], // Diff area color (red)
  includeAA: false,      // Include anti-aliasing differences
  alpha: 0.1,            // Blend original image in diff output
  aaColor: [255, 255, 0] // Anti-aliasing pixel color (yellow)
};

/**
 * Parse command line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const config = { ...DEFAULT_CONFIG };

  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    const value = args[i + 1];

    switch (key) {
      case '--baseline':
      case '-b':
        config.baseline = value;
        i++;
        break;
      case '--current':
      case '-c':
        config.current = value;
        i++;
        break;
      case '--output':
      case '-o':
        config.output = value;
        i++;
        break;
      case '--threshold':
      case '-t':
        config.threshold = parseFloat(value);
        i++;
        break;
      case '--diff-color':
        const [r, g, b] = value.split(',').map(Number);
        config.diffColor = [r, g, b];
        i++;
        break;
      case '--include-aa':
        config.includeAA = value === 'true';
        i++;
        break;
      case '--alpha':
        config.alpha = parseFloat(value);
        i++;
        break;
      case '--json':
        config.jsonOutput = true;
        break;
      case '--quiet':
      case '-q':
        config.quiet = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
      case '--version':
      case '-v':
        console.log('visual-diff.js v1.0.0');
        process.exit(0);
    }
  }

  return config;
}

/**
 * Print help message
 */
function printHelp() {
  console.log(`
Visual Regression Testing Tool
Part of nl-e2e-testing skill for Claude Code

Usage:
  node visual-diff.js --baseline <baseline.png> --current <current.png> [options]

Required Arguments:
  --baseline, -b <path>     Baseline image path
  --current, -c <path>      Current image path

Optional Arguments:
  --output, -o <path>       Diff image output path (default: diff-output.png)
  --threshold, -t <number>  Difference threshold 0-1 (default: 0.1)
                            Lower = more strict, Higher = more lenient
                            0.01-0.02: Pixel-exact (icons, buttons)
                            0.03-0.05: Allow minor differences (general UI)
                            0.05-0.10: Allow rendering differences (complex layouts)
  --diff-color <r,g,b>      Diff area color (default: 255,0,0 = red)
  --include-aa <bool>       Include anti-aliasing differences (default: false)
  --alpha <number>          Original image blend factor in diff (default: 0.1)
  --json                    Output results as JSON only
  --quiet, -q               Suppress console output
  --help, -h                Show help message
  --version, -v             Show version

Examples:
  # Basic comparison
  node visual-diff.js \\
    --baseline "baselines/button/default.png" \\
    --current "screenshots/button-current.png"

  # With strict threshold and diff output
  node visual-diff.js \\
    --baseline "baselines/toggle/light-mode.png" \\
    --current "current-screenshot.png" \\
    --threshold 0.02 \\
    --output "reports/diff-light-mode.png"

  # JSON output for CI integration
  node visual-diff.js \\
    --baseline "baseline.png" \\
    --current "current.png" \\
    --json --quiet

Return Codes:
  0 - Images match (difference within threshold)
  1 - Images don't match (difference exceeds threshold)
  2 - Error (file not found, format not supported, etc.)

Notes:
  - Both images must be PNG format
  - Images must have the same dimensions
  - A report JSON file is auto-generated alongside the diff image
`);
}

/**
 * Read PNG image
 */
function readPNG(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }
    const data = fs.readFileSync(filePath);
    return PNG.sync.read(data);
  } catch (error) {
    throw new Error(`Cannot read image ${filePath}: ${error.message}`);
  }
}

/**
 * Write PNG image
 */
function writePNG(filePath, png) {
  try {
    const buffer = PNG.sync.write(png);
    fs.writeFileSync(filePath, buffer);
  } catch (error) {
    throw new Error(`Cannot write image ${filePath}: ${error.message}`);
  }
}

/**
 * Ensure directory exists
 */
function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Generate test report
 */
function generateReport(config, result) {
  const report = {
    timestamp: new Date().toISOString(),
    baseline: path.resolve(config.baseline),
    current: path.resolve(config.current),
    output: config.output ? path.resolve(config.output) : null,
    threshold: config.threshold,
    thresholdPercent: (config.threshold * 100).toFixed(2) + '%',
    result: {
      totalPixels: result.totalPixels,
      differentPixels: result.differentPixels,
      differencePercentage: parseFloat(result.differencePercentage.toFixed(4)),
      differencePercentageFormatted: result.differencePercentage.toFixed(4) + '%',
      passed: result.passed
    },
    dimensions: {
      width: result.width,
      height: result.height
    },
    conclusion: result.passed ? 'PASS' : 'FAIL'
  };

  // Console output (unless quiet mode)
  if (!config.quiet) {
    console.log('\n=== Visual Regression Test Report ===');
    console.log(`Baseline: ${report.baseline}`);
    console.log(`Current:  ${report.current}`);
    console.log(`Diff:     ${report.output || 'Not generated'}`);
    console.log(`Dimensions: ${report.dimensions.width}x${report.dimensions.height}`);
    console.log(`Total pixels:     ${report.result.totalPixels.toLocaleString()}`);
    console.log(`Different pixels: ${report.result.differentPixels.toLocaleString()}`);
    console.log(`Difference:       ${report.result.differencePercentageFormatted}`);
    console.log(`Threshold:        ${report.thresholdPercent}`);
    console.log(`Result: ${report.conclusion === 'PASS' ? '✅ PASS' : '❌ FAIL'}`);
  }

  // JSON output mode
  if (config.jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  }

  // Save report to file
  if (config.output) {
    const reportPath = config.output.replace('.png', '-report.json');
    try {
      ensureDir(reportPath);
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
      if (!config.quiet) {
        console.log(`Report saved: ${reportPath}`);
      }
    } catch (error) {
      if (!config.quiet) {
        console.warn(`Warning: Cannot save report file ${reportPath}`);
      }
    }
  }

  return report;
}

/**
 * Main function
 */
async function main() {
  try {
    const config = parseArgs();

    // Validate required arguments
    if (!config.baseline || !config.current) {
      console.error('Error: Must provide --baseline and --current arguments');
      console.error('Use --help for usage information');
      process.exit(2);
    }

    // Validate threshold
    if (config.threshold < 0 || config.threshold > 1) {
      console.error('Error: Threshold must be between 0 and 1');
      process.exit(2);
    }

    // Check if files exist
    if (!fs.existsSync(config.baseline)) {
      console.error(`Error: Baseline image not found: ${config.baseline}`);
      process.exit(2);
    }

    if (!fs.existsSync(config.current)) {
      console.error(`Error: Current image not found: ${config.current}`);
      process.exit(2);
    }

    if (!config.quiet) {
      console.log('Starting visual diff comparison...');
    }

    // Read images
    if (!config.quiet) console.log('Reading baseline image...');
    const baselineImg = readPNG(config.baseline);

    if (!config.quiet) console.log('Reading current image...');
    const currentImg = readPNG(config.current);

    // Check dimensions
    if (baselineImg.width !== currentImg.width || baselineImg.height !== currentImg.height) {
      console.error(`Error: Image dimensions mismatch`);
      console.error(`Baseline: ${baselineImg.width}x${baselineImg.height}`);
      console.error(`Current:  ${currentImg.width}x${currentImg.height}`);
      process.exit(2);
    }

    // Prepare diff image
    let diffImg = null;
    if (config.output) {
      ensureDir(config.output);
      diffImg = new PNG({
        width: baselineImg.width,
        height: baselineImg.height
      });
    }

    // Perform pixel comparison
    if (!config.quiet) console.log('Performing pixel comparison...');
    const differentPixels = pixelmatch(
      baselineImg.data,
      currentImg.data,
      diffImg ? diffImg.data : null,
      baselineImg.width,
      baselineImg.height,
      {
        threshold: config.threshold,
        diffColor: config.diffColor,
        includeAA: config.includeAA,
        alpha: config.alpha,
        aaColor: config.aaColor
      }
    );

    const totalPixels = baselineImg.width * baselineImg.height;
    const differencePercentage = (differentPixels / totalPixels) * 100;

    // Pass if difference percentage is within threshold percentage
    // Note: pixelmatch threshold is per-pixel sensitivity, not overall percentage
    // We compare the percentage difference against threshold * 100
    const passed = differencePercentage <= (config.threshold * 100);

    // Save diff image if there are differences
    if (config.output) {
      if (differentPixels > 0) {
        if (!config.quiet) console.log('Generating diff image...');
        writePNG(config.output, diffImg);
      } else {
        if (!config.quiet) console.log('No differences found, skipping diff image generation.');
      }
    }

    // Generate report
    const result = {
      totalPixels,
      differentPixels,
      differencePercentage,
      passed,
      width: baselineImg.width,
      height: baselineImg.height
    };

    generateReport(config, result);

    // Exit with appropriate code
    process.exit(passed ? 0 : 1);

  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(2);
  }
}

// Run main function
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

// Export for programmatic use
export { main as visualDiff };
export default main;
