#!/usr/bin/env node

/**
 * 视觉回归测试工具
 * 使用 pixelmatch 进行像素级对比，生成差异报告
 */

import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 默认配置
const DEFAULT_CONFIG = {
  threshold: 0.1,        // 差异阈值 (0-1)
  diffColor: [255, 0, 0], // 差异区域颜色 (红色)
  includeAA: false       // 是否包含抗锯齿差异
};

/**
 * 解析命令行参数
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const config = { ...DEFAULT_CONFIG };

  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];

    switch (key) {
      case '--baseline':
        config.baseline = value;
        break;
      case '--current':
        config.current = value;
        break;
      case '--output':
        config.output = value;
        break;
      case '--threshold':
        config.threshold = parseFloat(value);
        break;
      case '--diff-color':
        const [r, g, b] = value.split(',').map(Number);
        config.diffColor = [r, g, b];
        break;
      case '--include-aa':
        config.includeAA = value === 'true';
        break;
      case '--help':
        printHelp();
        process.exit(0);
    }
  }

  return config;
}

/**
 * 打印帮助信息
 */
function printHelp() {
  console.log(`
视觉回归测试工具

用法:
  node visual-diff.js --baseline <基线图片> --current <当前图片> [选项]

必需参数:
  --baseline <path>     基线图片路径
  --current <path>      当前图片路径

可选参数:
  --output <path>       差异图片输出路径 (默认: diff-output.png)
  --threshold <number>  差异阈值 0-1 (默认: 0.1)
  --diff-color <r,g,b>  差异区域颜色 (默认: 255,0,0)
  --include-aa <bool>   包含抗锯齿差异 (默认: false)
  --help               显示帮助信息

示例:
  node visual-diff.js \\
    --baseline "baselines/toggle/light-mode.png" \\
    --current "current-screenshot.png" \\
    --threshold 0.05 \\
    --output "reports/diff-report.png"

返回码:
  0 - 图片匹配（差异在阈值内）
  1 - 图片不匹配（差异超过阈值）
  2 - 错误（文件不存在、格式不支持等）
`);
}

/**
 * 读取 PNG 图片
 */
function readPNG(filePath) {
  try {
    const data = fs.readFileSync(filePath);
    return PNG.sync.read(data);
  } catch (error) {
    throw new Error(`无法读取图片 ${filePath}: ${error.message}`);
  }
}

/**
 * 写入 PNG 图片
 */
function writePNG(filePath, png) {
  try {
    const buffer = PNG.sync.write(png);
    fs.writeFileSync(filePath, buffer);
  } catch (error) {
    throw new Error(`无法写入图片 ${filePath}: ${error.message}`);
  }
}

/**
 * 确保目录存在
 */
function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * 生成测试报告
 */
function generateReport(config, result) {
  const report = {
    timestamp: new Date().toISOString(),
    baseline: config.baseline,
    current: config.current,
    output: config.output,
    threshold: config.threshold,
    result: {
      totalPixels: result.totalPixels,
      differentPixels: result.differentPixels,
      differencePercentage: result.differencePercentage,
      passed: result.passed
    },
    conclusion: result.passed ? '✅ 测试通过' : '❌ 测试失败'
  };

  // 输出到控制台
  console.log('\n=== 视觉回归测试报告 ===');
  console.log(`基线图片: ${report.baseline}`);
  console.log(`当前图片: ${report.current}`);
  console.log(`差异图片: ${report.output || '未生成'}`);
  console.log(`总像素数: ${report.result.totalPixels.toLocaleString()}`);
  console.log(`差异像素: ${report.result.differentPixels.toLocaleString()}`);
  console.log(`差异百分比: ${report.result.differencePercentage.toFixed(4)}%`);
  console.log(`阈值设置: ${(config.threshold * 100).toFixed(2)}%`);
  console.log(`测试结果: ${report.conclusion}`);

  // 保存报告到文件
  if (config.output) {
    const reportPath = config.output.replace('.png', '-report.json');
    try {
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
      console.log(`详细报告: ${reportPath}`);
    } catch (error) {
      console.warn(`警告: 无法保存报告文件 ${reportPath}`);
    }
  }

  return report;
}

/**
 * 主函数
 */
async function main() {
  try {
    const config = parseArgs();

    // 验证必需参数
    if (!config.baseline || !config.current) {
      console.error('错误: 必须提供 --baseline 和 --current 参数');
      console.error('使用 --help 查看帮助信息');
      process.exit(2);
    }

    // 检查文件是否存在
    if (!fs.existsSync(config.baseline)) {
      console.error(`错误: 基线图片不存在: ${config.baseline}`);
      process.exit(2);
    }

    if (!fs.existsSync(config.current)) {
      console.error(`错误: 当前图片不存在: ${config.current}`);
      process.exit(2);
    }

    console.log('开始视觉差异对比...');

    // 读取图片
    console.log('读取基线图片...');
    const baselineImg = readPNG(config.baseline);

    console.log('读取当前图片...');
    const currentImg = readPNG(config.current);

    // 检查图片尺寸
    if (baselineImg.width !== currentImg.width || baselineImg.height !== currentImg.height) {
      console.error(`错误: 图片尺寸不匹配`);
      console.error(`基线: ${baselineImg.width}x${baselineImg.height}`);
      console.error(`当前: ${currentImg.width}x${currentImg.height}`);
      process.exit(2);
    }

    // 准备差异图片
    let diffImg = null;
    if (config.output) {
      ensureDir(config.output);
      diffImg = new PNG({
        width: baselineImg.width,
        height: baselineImg.height
      });
    }

    // 执行像素对比
    console.log('执行像素对比...');
    const differentPixels = pixelmatch(
      baselineImg.data,
      currentImg.data,
      diffImg ? diffImg.data : null,
      baselineImg.width,
      baselineImg.height,
      {
        threshold: config.threshold,
        diffColor: config.diffColor,
        includeAA: config.includeAA
      }
    );

    const totalPixels = baselineImg.width * baselineImg.height;
    const differencePercentage = (differentPixels / totalPixels) * 100;
    const passed = differencePercentage <= (config.threshold * 100);

    // 保存差异图片
    if (config.output && differentPixels > 0) {
      console.log('生成差异图片...');
      writePNG(config.output, diffImg);
    }

    // 生成报告
    const result = {
      totalPixels,
      differentPixels,
      differencePercentage,
      passed
    };

    generateReport(config, result);

    // 根据测试结果设置退出码
    process.exit(passed ? 0 : 1);

  } catch (error) {
    console.error(`错误: ${error.message}`);
    process.exit(2);
  }
}

// 运行主函数
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { main as visualDiff };