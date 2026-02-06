# 自然语言 E2E 测试框架

基于 AI 驱动的自然语言端到端测试方案，支持 Gherkin 语法、智能自愈定位和视觉回归测试。

---

## 快速命令参考

### 与 AI Agent 交互

| 你说 | AI 执行 |
|------|--------|
| `测试 [组件名]` | 日常功能测试（不含视觉回归） |
| `测试 [组件名]，包含视觉回归` | 功能测试 + 对比基线截图 |
| `更新 [组件名] 的视觉基线` | 创建/更新基线截图（不执行功能测试） |
| `生成 [组件路径] 的测试脚本` | 分析组件并生成 .test.md |
| `批量测试所有组件` | 运行 src/components/ 下所有测试 |

### 示例

```
# 日常开发 - 快速验证功能
测试 DarkModeToggle

# UI 变更后 - 验证功能 + 检查视觉差异
测试 DarkModeToggle，包含视觉回归

# UI 有意变更后 - 更新基线
更新 DarkModeToggle 的视觉基线

# 新组件 - 生成测试脚本
生成 src/components/NewFeature.jsx 的测试脚本
```

---

## 测试模式说明

### 模式 1: 日常功能测试（默认）

**适用场景**: 日常开发、CI 流水线、功能验证

```
测试 DarkModeToggle
```

- ✅ 执行所有功能测试用例
- ✅ 使用 JavaScript 验证状态
- ❌ 不截图（除非失败）
- ❌ 不对比基线

**效率**: 快速（~2分钟），低 token 消耗

### 模式 2: 包含视觉回归测试

**适用场景**: PR 审核、UI 变更验证、发布前检查

```
测试 DarkModeToggle，包含视觉回归
```

- ✅ 执行所有功能测试用例
- ✅ 截取关键状态截图
- ✅ 与基线对比，生成差异报告
- ⚠️ 差异超阈值则标记失败

**效率**: 较慢（~5分钟），需要基线存在

### 模式 3: 更新视觉基线

**适用场景**: UI 有意变更后、首次创建基线

```
更新 DarkModeToggle 的视觉基线
```

- ✅ 截取所有关键状态截图
- ✅ 保存到 baselines/[组件名]/
- ❌ 不执行功能验证
- ⚠️ 需要人工确认变更是预期的

**重要**: 基线更新后应提交到 Git，便于追溯

---

## 视觉基线管理

### 基线文件结构

```
baselines/
└── DarkModeToggle/
    ├── light-mode.png      # 浅色模式
    ├── dark-mode.png       # 深色模式
    └── focus-state.png     # 焦点状态
```

### 基线更新时机

| 场景 | 操作 |
|------|------|
| **首次创建** | `更新 [组件名] 的视觉基线` |
| **UI 有意变更** | 1. 确认变更符合设计 → 2. 更新基线 → 3. 提交 Git |
| **测试失败** | 1. 调查原因 → 2. 是 bug 则修复代码，是预期变更则更新基线 |
| **依赖升级** | 检查是否影响渲染，必要时更新基线 |

### 最佳实践

1. **基线提交到 Git** - 便于追溯历史、团队共享
2. **PR 中审核基线变更** - 视觉变更应该被审核
3. **不要自动更新基线** - 每次失败都应该调查原因
4. **分环境维护基线** - 不同分辨率/浏览器分别管理

---

## 核心特性

### 1. Gherkin 语法支持
采用业界标准的 BDD (行为驱动开发) 语法，使测试用例更易读、更易维护：

```gherkin
Feature: 深色模式切换功能
  As a 用户
  I want to 点击切换按钮从浅色模式切换到深色模式
  So that 能够在不同光线条件下获得更好的视觉体验

Scenario: 浅色切换到深色模式
  Given 当前处于浅色模式（默认状态）
  When 点击深色模式切换按钮
  Then 页面应切换到深色主题
  And 按钮状态应更新为深色模式激活状态
```

### 2. 智能自愈定位
当 CSS 选择器失败时，AI 会自动尝试多种回退策略：

1. 刷新 snapshot，重新获取元素引用
2. 使用备用 CSS 选择器
3. **语义定位** - AI 基于元素描述在当前 DOM 中重新定位
4. JavaScript 回退执行

语义定位示例：
```bash
# AI 根据语义描述找到元素
agent-browser find "顶部导航栏右侧的深色模式切换按钮" --session test
agent-browser click @found-element --session test
```

### 3. 视觉回归测试
基于 pixelmatch 的像素级对比，确保 UI 变更符合预期：

```bash
# 保存基线截图
agent-browser screenshot --session test --output "baselines/Component/baseline.png"

# 运行对比
node tools/visual-diff.js \
  --baseline "baselines/Component/baseline.png" \
  --current "current.png" \
  --threshold 0.05 \
  --output "reports/diff.png"
```

## 目录结构

```
nl-tests/
├── README.md                    # 本文件
├── TESTING-PROMPT-TEMPLATE.md   # 测试脚本生成/执行模板
├── src/
│   └── components/              # 组件测试脚本
│       ├── DarkModeToggle.test.md
│       ├── LoginForm.test.md
│       └── GlobalSearch.test.md
├── baselines/                   # 视觉基线截图库
│   ├── README.md
│   └── DarkModeToggle/
├── tools/                       # 工具脚本
│   └── visual-diff.js           # 视觉差异对比工具
└── reports/                     # 测试报告输出
```

## 快速开始

### 1. 生成测试脚本

让 AI 分析组件并生成测试脚本：

```
分析组件 src/components/DarkModeToggle.jsx 并在 nl-tests 目录下生成自然语言测试脚本
```

### 2. 执行测试

让 AI 执行生成的测试脚本：

```
执行 nl-tests/src/components/DarkModeToggle.test.md 中的测试脚本
```

### 3. 批量测试

执行所有测试并生成报告：

```
依次执行 nl-tests/src/components/ 下所有测试脚本并生成汇总报告
```

## 测试脚本格式

每个测试脚本包含以下章节：

| 章节 | 说明 |
|------|------|
| 测试场景 (Gherkin) | BDD 格式的场景描述 |
| 前置条件 | 测试所需的初始状态 |
| 测试步骤 | 具体的操作步骤 |
| 预期结果 | 期望的测试结果 |
| 验证方式 | JavaScript 验证代码 |
| 元素定位 | CSS 选择器 + 语义描述 |
| 交互策略 | 首选方式 + 回退方式 |
| 视觉回归测试 | 基线对比节点和命令 |

### 元素定位表格示例

```markdown
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid |
|---------|----------|-----------|---------|-------------|
| 切换按钮 | 顶部导航栏右侧的深色模式切换按钮 | `[role="switch"]` | `button[aria-checked]` | 无 |
```

## 视觉回归工具

### 命令行参数

```bash
node tools/visual-diff.js [选项]

必需参数:
  --baseline <path>     基线图片路径
  --current <path>      当前图片路径

可选参数:
  --output <path>       差异图片输出路径
  --threshold <number>  差异阈值 0-1 (默认: 0.1)
  --diff-color <r,g,b>  差异区域颜色 (默认: 255,0,0)
  --help               显示帮助信息
```

### 阈值设置建议

| 组件类型 | 推荐阈值 | 说明 |
|---------|---------|------|
| 严格组件 (按钮、图标) | 0.01-0.02 | 像素精确匹配 |
| 一般组件 (卡片、面板) | 0.03-0.05 | 允许轻微渲染差异 |
| 复杂布局 (整页) | 0.05-0.10 | 容忍动态内容变化 |

### 返回码

- `0` - 测试通过（差异在阈值内）
- `1` - 测试失败（差异超过阈值）
- `2` - 错误（文件不存在等）

## 自愈定位策略

测试执行时的元素定位回退流程：

```
首次尝试: agent-browser click @ref
    ↓ 失败
等待 500ms + 刷新 snapshot
    ↓ 失败
使用备用 CSS 选择器
    ↓ 失败
语义定位: agent-browser find "元素语义描述"
    ↓ 失败
JavaScript 回退: document.querySelector(...).click()
    ↓ 失败
记录错误 + 截图 → 继续下一个测试
```

## 测试环境

### 占位符

测试脚本使用以下占位符，执行时自动替换：

| 占位符 | 说明 | 获取方式 |
|--------|------|----------|
| `${client_url}` | 前端应用 URL | `npm run dev:status` |
| `${test_username}` | 测试账户用户名 | 默认: `test` |
| `${test_password}` | 测试账户密码 | 默认: `test1234` |

### 执行前检查

```bash
# 确保开发服务器运行
npm run dev:status

# 输出示例
# Client URL: http://localhost:5174
```

## 最佳实践

### 测试脚本编写

1. **使用 Gherkin 语法** - 提高可读性和结构性
2. **提供语义描述** - 每个元素都添加人类可读的描述
3. **设置合理阈值** - 视觉回归根据组件类型调整
4. **明确依赖关系** - 串行测试要标明依赖

### 基线管理

1. **命名规范**: `[组件名]-[状态]-baseline.png`
2. **定期更新**: UI 变更后及时更新基线
3. **版本控制**: 重要基线提交到 git

### 执行策略

1. **串行 vs 独立**: 有状态依赖选串行，否则选独立
2. **截图时机**: 关键状态变化前后都截图
3. **错误处理**: 单个测试失败不影响后续测试

## 技术栈

- **浏览器自动化**: agent-browser (Playwright)
- **视觉对比**: pixelmatch + pngjs
- **测试语法**: Gherkin (BDD)
- **AI 集成**: Claude Code 自然语言理解

## 相关文档

- [测试模板详细说明](./TESTING-PROMPT-TEMPLATE.md)
- [视觉基线管理指南](./baselines/README.md)
- [项目主文档](../CLAUDE.md)
