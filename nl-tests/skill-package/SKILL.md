# Natural Language E2E Testing Framework

A Claude Code skill for AI-driven E2E testing using natural language Markdown scripts, with Gherkin syntax, intelligent self-healing locators, and visual regression support.

## Core Features

- **Natural Language Driven** - Markdown scripts instead of code, easy to understand and maintain
- **AI-Native Self-Healing** - Semantic-based element location reduces maintenance costs
- **Gherkin/BDD Built-in** - Industry-standard test description format
- **Visual Regression Support** - Built-in pixelmatch visual comparison tool
- **agent-browser Integration** - CLI-driven browser automation
- **Complete Workflow** - Generate → Execute → Verify → Report

## Use Cases

1. **Generate Test Scripts** - Analyze component code to auto-generate Markdown test scripts
2. **Execute Functional Tests** - Automate test scenarios using agent-browser
3. **Visual Regression Verification** - Compare screenshots to detect UI changes
4. **Test Report Generation** - Auto-generate structured test reports

## Prerequisites

- **agent-browser skill** - Browser automation (must be installed)
- **Node.js** (v18+) - Run visual-diff.js tool
- **pixelmatch package** - Visual comparison functionality

Install dependencies:
```bash
npm install pixelmatch pngjs
```

## Quick Start

### 1. Generate Test Script

```
Generate test script for component src/components/MyComponent.jsx
```

The AI Agent will:
1. Analyze component code to understand functionality and interactions
2. Generate Markdown script with Gherkin scenarios
3. Provide element locator table and self-healing strategies
4. Save to `${test_dir}/MyComponent.test.md`

### 2. Execute Tests

```
Test MyComponent
```

The AI Agent will:
1. Get environment configuration (${client_url}, etc.)
2. Open browser using agent-browser
3. Execute test steps (input, click, verify)
4. Generate test report and save screenshots

### 3. Visual Regression Testing

```
Test MyComponent with visual regression
```

The AI Agent will:
1. Execute functional tests
2. Compare screenshots with baseline files
3. Generate diff reports
4. Update baselines (if needed)

## Command Reference

### Generate Test Script
```
Generate test script for [component-path]
Analyze component [component-path] and generate natural language test script
```

### Execute Functional Tests
```
Test [ComponentName]
Execute test script for [ComponentName]
Run ${test_dir}/[ComponentName].test.md
```

### Visual Regression Testing
```
Test [ComponentName] with visual regression
Execute [ComponentName] tests and perform visual comparison
```

### Update Visual Baselines
```
Update visual baselines for [ComponentName]
Rebuild baseline screenshots for [ComponentName]
```

## Configuration Parameters

Configure these parameters before use:

| Parameter | Description | Example |
|-----------|-------------|---------|
| `${client_url}` | Frontend application URL | `http://localhost:5173` |
| `${server_url}` | Backend API URL | `http://localhost:3000` |
| `${test_dir}` | Test scripts directory | `nl-tests/src/components` |
| `${baseline_dir}` | Visual baselines directory | `nl-tests/baselines` |
| `${report_dir}` | Report output directory | `nl-tests/reports` |
| `${test_username}` | Test username | `test` |
| `${test_password}` | Test password | `test1234` |

## Directory Structure

After using this skill, create the following directory structure:

```
nl-tests/
├── src/
│   └── components/           # Test scripts (.test.md files)
├── baselines/                # Visual baseline screenshots (commit to git)
│   └── [ComponentName]/
├── reports/                  # Test reports (don't commit to git)
│   └── [ComponentName]/
└── tools/
    └── visual-diff.js        # Visual comparison tool
```

## Best Practices

### 1. Test Target Selection
- ✅ Prefer highly independent components
- ✅ Choose components with obvious visual changes
- ⚠️ Avoid components with complex auth dependencies as first choice

### 2. Script Quality Requirements
- Use selector priority: data-testid > aria-label > CSS class
- Use conditional waits instead of fixed waits
- Provide backup selectors and semantic descriptions for self-healing
- Batch validations to reduce tool calls

### 3. Visual Regression Management
- Baseline files should be committed to version control
- Set reasonable diff thresholds (0.01-0.10)
- Update baselines promptly to reflect UI changes

### 4. Error Handling Strategy
- 5-level self-healing: ref → refresh → CSS → semantic location → JS fallback
- Timeout handling: Continue to next test without interrupting entire flow
- Failure attribution: Environment issues, script issues, product bugs, expected changes

## Comparison with Existing Skills

| Feature | nl-e2e-testing | webapp-testing | Other E2E Frameworks |
|---------|----------------|----------------|----------------------|
| Script Format | Markdown | Code | Code |
| AI Self-Healing | ✅ Semantic location | ❌ | ❌ |
| Learning Curve | Low (natural language) | Medium (programming) | High (framework) |
| Maintenance Cost | Low (AI-assisted) | High (manual fix) | High |
| Visual Regression | ✅ Built-in | ⚠️ Extra config needed | ⚠️ |
| BDD Support | ✅ Native Gherkin | ❌ | Plugin needed |

## Troubleshooting

### Common Issues

1. **agent-browser not installed**
   ```
   Error: agent-browser: command not found
   Solution: Install agent-browser skill first
   ```

2. **Node.js version too low**
   ```
   Error: pixelmatch cannot run
   Solution: Upgrade to Node.js 18+
   ```

3. **Test timeout**
   ```
   Error: element not found
   Solution: Check if app is started, adjust wait times
   ```

### Debugging Tips

- Check agent-browser session logs
- Verify selectors in test scripts are correct
- Confirm prerequisites are met
- Use failure screenshots for problem analysis

## Changelog

### v1.0.0 (2026-02-06)
- Initial release
- Support Markdown script generation and execution
- Built-in AI self-healing mechanism
- Integrated pixelmatch visual regression testing
- Complete agent-browser workflow

## License

This skill is open source under MIT license, free to use and modify.

---

*This skill was extracted from the testing-improvements branch of the claudecodeui project, generalized to support E2E testing needs for any frontend project.*
