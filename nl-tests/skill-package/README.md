# nl-e2e-testing Skill Package

A reusable Claude Code skill for AI-driven E2E testing using natural language Markdown scripts.

## Package Contents

```
skill-package/
├── SKILL.md                    # Main skill documentation (Claude Code entry point)
├── templates/
│   ├── test-generation.md      # Template for generating test scripts
│   └── test-execution.md       # Template for executing tests
├── tools/
│   └── visual-diff.js          # Pixel-level visual comparison tool
├── examples/
│   └── sample.test.md          # Sample test script
├── config/
│   └── default.json            # Default configuration
└── README.md                   # This file
```

## Installation

### Option 1: Copy to Project

Copy this entire `skill-package` directory to your project:

```bash
# In your target project
mkdir -p nl-tests
cp -r /path/to/skill-package/* nl-tests/

# Install dependencies
npm install pixelmatch pngjs
```

### Option 2: Use as Claude Code Skill

Copy to Claude Code skills directory:

```bash
# Copy to user skills directory
cp -r skill-package ~/.claude/skills/nl-e2e-testing

# Or to project skills directory
mkdir -p .claude/skills
cp -r skill-package .claude/skills/nl-e2e-testing
```

## Prerequisites

1. **agent-browser skill** must be installed
2. **Node.js v18+** for visual-diff.js
3. **npm packages**: `pixelmatch`, `pngjs`

## Quick Start

### 1. Generate Test Script

Say to Claude Code:
```
Generate test script for src/components/MyButton.jsx
```

### 2. Run Tests

```
Test MyButton
```

### 3. Run with Visual Regression

```
Test MyButton with visual regression
```

### 4. Update Baselines

```
Update visual baselines for MyButton
```

## Configuration

Edit `config/default.json` to customize:

- Directory paths
- Visual regression thresholds
- Timeout values
- Retry strategies
- Screenshot settings

## Directory Setup

After installation, create this structure in your project:

```
your-project/
├── nl-tests/
│   ├── src/
│   │   └── components/        # Test scripts (.test.md)
│   ├── baselines/             # Visual baselines (commit to git)
│   ├── reports/               # Test reports (gitignore)
│   └── tools/
│       └── visual-diff.js
└── ...
```

Add to `.gitignore`:
```
nl-tests/reports/
```

## Key Features

- **Markdown-based test scripts** - No coding required
- **Gherkin/BDD syntax** - Industry-standard test descriptions
- **AI self-healing** - 5-level retry strategy for element location
- **Visual regression** - Pixel-level screenshot comparison
- **Batch validation** - Optimized for fewer tool calls
- **Conditional waits** - Smart waiting instead of fixed delays

## Documentation

- [SKILL.md](./SKILL.md) - Complete skill documentation
- [test-generation.md](./templates/test-generation.md) - Test generation template
- [test-execution.md](./templates/test-execution.md) - Test execution template
- [sample.test.md](./examples/sample.test.md) - Example test script

## License

MIT License - Free to use and modify.

---

*Extracted from claudecodeui/testing-improvements branch*
