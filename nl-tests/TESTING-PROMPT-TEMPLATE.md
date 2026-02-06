# 自然语言 E2E 测试工作流程

## 概述

此工作流程用于让 Claude Code 分析前端组件并生成/执行自然语言测试脚本。支持 Gherkin 语法、智能自愈机制和视觉回归测试。

---

## 测试环境配置

测试脚本中使用占位符来表示环境相关的配置，执行时需要动态获取实际值。

### 占位符说明

| 占位符 | 说明 | 获取方式 |
|--------|------|----------|
| `${client_url}` | 前端应用 URL | `npm run dev:status` 中的 Client URL |
| `${server_url}` | 后端 API URL | `npm run dev:status` 中的 Server Port |
| `${test_username}` | 测试账户用户名 | 默认: `test` |
| `${test_password}` | 测试账户密码 | 默认: `test1234` |

### 执行前获取配置

在执行测试前，运行以下命令获取当前环境配置：

```bash
npm run dev:status
```

输出示例：
```
Status: Running

Server:
  Port: 3000
  PID: 40548 (running)

Client:
  URL: http://localhost:5174   <-- 这是 {client_url}
  Port: 5174
```

### 测试脚本编写规范

测试脚本中**不要硬编码** URL，使用占位符：

```markdown
## 前置条件
- 应用已启动并运行在 ${client_url}
- 使用测试账户登录（用户名: `${test_username}`，密码: `${test_password}`）
```

---

## 阶段 1：生成测试脚本

### 提示词模板

```
## Goal
分析指定的前端组件，生成自然语言 E2E 测试脚本。

## 目标组件
- [组件路径，如 src/components/DarkModeToggle.jsx]

## Task
1. 阅读组件代码，理解：
   - 组件的用途和功能
   - 用户交互点（按钮、输入框、快捷键等）
   - 状态变化和副作用
   - 成功/失败的判断条件

2. 生成自然语言测试脚本，格式如下：
```markdown
# [组件名] 组件测试脚本

## 组件概述
[简要描述组件功能]

## 执行模式
- [ ] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：如果测试之间有状态依赖（如测试2依赖测试1的结果），选择串行；否则选择独立。

---

# 测试：[测试场景名称]

## 测试场景 (Gherkin)
```gherkin
Feature: [功能名称]
  As a [用户角色]
  I want to [目标行为]
  So that [预期价值]

Scenario: [场景名称]
  Given [前置条件]
  When [用户操作]
  Then [预期结果]
  And [额外验证]
```

## 前置条件
- [需要的初始状态]
- [环境要求]
- [如依赖其他测试，明确标注：依赖「测试X」执行完成]

## 测试步骤
1. [具体操作描述]
2. [具体操作描述]
...

## 预期结果
- [可验证的结果 1]
- [可验证的结果 2]

## 验证方式
提供至少一种可程序化验证的方式：
- DOM 检查：`document.querySelector("[aria-checked]").getAttribute("aria-checked") === "true"`
- 类名检查：`document.documentElement.classList.contains("dark")`
- localStorage：`localStorage.getItem("theme") === "dark"`
- 网络请求：检查特定 API 是否被调用
- 视觉验证：截图对比（作为补充）

**⚠️ 批量验证优化（重要）**：
将多个验证点合并到**单个 eval 调用**中，避免多次工具调用：

```bash
# ❌ 低效方式 - 每个验证一次调用
agent-browser get attr @e1 aria-checked --session [session-name]
agent-browser eval 'document.documentElement.classList.contains("dark")' --session [session-name]
agent-browser eval 'localStorage.getItem("theme")' --session [session-name]

# ✅ 高效方式 - 单次调用返回所有验证结果
agent-browser eval 'JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme"),
  isVisible: document.querySelector("[role=switch]")?.offsetHeight > 0
})' --session [session-name]
```

**snapshot 刷新策略**：
- ✅ 需要刷新：页面跳转、DOM 结构变化（打开模态框、展开菜单）
- ❌ 不需要刷新：CSS 类变化、属性变化（主题切换、状态切换）

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| [元素名] | [语义描述，用于AI自愈定位] | `[选择器]` | `[备用选择器或 XPath]` | `[data-testid值]` |

**定位优先级**：`data-testid` > `aria-label` > CSS 类选择器 > 文本内容

## 自愈定位策略
当 CSS 选择器失败时，按以下顺序尝试：
1. **刷新 snapshot**，重新获取 ref
2. **使用备用 CSS 选择器**
3. **语义定位**：基于元素描述让 AI 在当前 DOM 中重新定位
   - 提供元素的语义描述（如"深色模式切换按钮"、"用户头像下拉菜单"）
   - AI 分析当前页面 snapshot 找到匹配元素
   - 使用 `agent-browser find "语义描述" --session [session-name]` 命令
4. **JavaScript 回退**：直接执行 DOM 操作

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| [操作名] | `agent-browser click @ref` | `document.querySelector('[selector]').click()` | 2 | 500ms |

**遮罩层交互**：对于半透明遮罩层，使用坐标点击而非选择器：
```bash
agent-browser click --position "100,300" --session [session-name]
```

## 资源依赖
- [ ] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
[测试后如何恢复初始状态，如切回浅色模式、清除输入等]

## 预估时间
[预估执行时间，如 30秒/1分钟/2分钟]

## 截图要求
- [ ] 测试开始前截图（初始状态）
- [ ] 关键操作后截图（状态变化）
- [ ] 测试结束时截图（最终状态）
- [ ] 失败时必须截图（用于调试）

**⚠️ 截图优化策略**：
- **最小化截图数量**：每个测试最多 2 张（初始 + 最终/失败）
- **避免中间过程截图**：除非需要视觉回归对比
- **失败时必须截图**：这是唯一强制的截图点

截图命名规范：`[组件名]-[测试编号]-[步骤]-[时间戳].png`

## 视觉回归测试

### 目录结构
```
nl-tests/
├── baselines/                    # 基线截图库（提交到 git）
│   └── [ComponentName]/          # 各组件的基线
│       ├── light-mode.png        # 浅色模式基线
│       ├── dark-mode.png         # 深色模式基线
│       └── focus-state.png       # 焦点状态基线
├── tools/
│   └── visual-diff.js            # 视觉差异对比工具
└── reports/                      # 测试报告（不提交到 git）
    └── [ComponentName]/
        ├── diff-light-mode.png   # 差异图片
        └── report.json           # 测试报告
```

### 基线管理流程

**首次运行（创建基线）**：
```bash
# 1. 截取关键状态截图
agent-browser screenshot "nl-tests/baselines/[ComponentName]/light-mode.png" --session [session-name]

# 2. 切换状态后截取
agent-browser eval 'document.querySelector("[role=switch]").click()' --session [session-name]
agent-browser wait --fn 'document.documentElement.classList.contains("dark")' --session [session-name]
agent-browser screenshot "nl-tests/baselines/[ComponentName]/dark-mode.png" --session [session-name]
```

**后续运行（对比验证）**：
```bash
# 1. 截取当前状态到临时目录
agent-browser screenshot "/tmp/current-light-mode.png" --session [session-name]

# 2. 执行视觉对比
node nl-tests/tools/visual-diff.js \
  --baseline "nl-tests/baselines/[ComponentName]/light-mode.png" \
  --current "/tmp/current-light-mode.png" \
  --threshold 0.05 \
  --output "nl-tests/reports/[ComponentName]/diff-light-mode.png"

# 返回码：0=通过，1=失败（差异超阈值），2=错误
```

### 阈值设置建议
| 组件类型 | 阈值 | 说明 |
|---------|------|------|
| 图标/按钮 | 0.01-0.02 | 像素精确匹配 |
| 切换开关 | 0.03-0.05 | 允许轻微抗锯齿差异 |
| 复杂布局 | 0.05-0.10 | 允许字体渲染差异 |

### 测试脚本中的视觉回归节点

在测试脚本中明确标记需要视觉回归验证的节点：

```markdown
## 视觉回归检查点
| 节点 | 基线文件 | 阈值 | 说明 |
|------|----------|------|------|
| 初始浅色模式 | `light-mode.png` | 0.05 | 组件默认状态 |
| 切换后深色模式 | `dark-mode.png` | 0.05 | 主题切换后状态 |
| 焦点状态 | `focus-state.png` | 0.03 | 键盘焦点环可见 |
```

### 基线更新策略
- **自动更新**：当测试脚本包含 `--update-baseline` 标记时，覆盖基线
- **手动更新**：UI 有意更改后，手动复制新截图替换基线
- **版本控制**：基线图片应提交到 git，便于追踪 UI 变化历史

### ⚠️ 视觉回归执行规则（强制）

**即使基线刚创建，也必须运行 visual-diff.js！**

常见错误推理（禁止）：
- ❌ "既然基线是刚创建的，肯定匹配，不需要比较"
- ❌ "这是首次运行，跳过视觉回归对比"
- ❌ "基线和截图是同一文件，比较没意义"

正确做法：
- ✅ **始终运行 visual-diff.js**，无论基线是否刚创建
- ✅ 这是验证工具链正常工作的关键步骤
- ✅ 运行后会生成 `-report.json` 文件，证明对比已执行
- ✅ 0% 差异也是有效的测试结果，必须记录

**强制执行检查清单**：
```
□ 每个基线文件都执行了 visual-diff.js 对比
□ 每个基线都生成了 reports/[ComponentName]/diff-xxx-report.json
□ 所有报告文件都记录了差异百分比（包括 0%）
□ 测试摘要包含视觉回归结果表格
```

## 备注
- [特殊注意事项]
- [已知的交互问题，如需要使用 JS 方式点击]
```

## Output
将测试脚本保存到 `nl-tests/src/components/[组件名].test.md`

## 重要
- 只读源代码进行分析，不要修改任何文件
- 脚本使用中文编写
- 步骤要具体到可以被 agent-browser 执行
- 包含正向和负向测试场景
- **前置条件必须明确且可操作**
- **必须提供元素的 CSS 选择器**，不能只有描述
- **必须提供可程序化的验证方式**，不能只有视觉描述
- **明确测试间的依赖关系**，或确保每个测试完全独立
```

---

## 阶段 2：执行测试脚本

### 提示词模板

```
## Goal
使用 agent-browser 执行指定的自然语言 E2E 测试脚本。

## 测试脚本位置
nl-tests/src/components/[组件名].test.md

## Task
1. **获取测试环境配置**（必须先执行）
   ```bash
   npm run dev:status
   ```
   从输出中获取 `client_url`（Client URL 字段）

2. 读取测试脚本文件

3. 调用 `agent-browser` skill 获取使用指南

4. **将脚本中的占位符替换为实际值**：
   - `${client_url}` → 从 dev:status 获取的 URL
   - `${test_username}` → `test`
   - `${test_password}` → `test1234`

5. **确保前置条件满足**

6. 按脚本步骤执行测试：
   - 使用 `agent-browser open [实际URL] --session [session-name]` 打开浏览器
   - 按脚本步骤操作（输入、点击等）
   - 在关键步骤截图验证
   - 测试完成后使用 `agent-browser close --session [session-name]` 关闭浏览器

## 输出格式
```markdown
## 测试报告：[组件名] 组件

### 测试 1：[测试名称]
- 状态：通过/失败
- 步骤执行情况：...
- 截图：[描述或路径]
- 问题（如有）：...

### 总结
...
```

## 重要
- 每个 agent-browser 命令都必须带 `--session [session-name]` 参数
- 测试完成后必须关闭浏览器会话
- 如果前置条件不满足，先执行必要的准备步骤
- 如果某个测试失败，记录失败原因但继续执行下一个测试
- **必须执行脚本中的所有测试场景**，不要只执行第一个

## 自动重试机制（增强版）

当元素交互失败时，按以下流程重试：

1. **首次尝试**：使用 `agent-browser click @ref`
2. **等待 DOM 更新**：`await new Promise(r => setTimeout(r, 500))`（状态变化后）
3. **重试 1**：刷新 snapshot，重新获取元素引用，再次尝试
4. **重试 2**：使用备用 CSS 选择器
5. **重试 3**：**语义定位** - 使用 AI 基于元素描述重新定位
   ```bash
   agent-browser find "深色模式切换按钮" --session [session-name]
   agent-browser click @found-element --session [session-name]
   ```
6. **重试 4**：使用 JS 回退方式 `agent-browser exec 'document.querySelector(...).click()'`
7. **最终失败**：记录错误，截图保存，继续下一个测试

```
增强重试流程伪代码：
for attempt in [1, 2, 3, 4, 5]:
    if attempt == 1:
        try: agent-browser click @ref
    elif attempt == 2:
        sleep(500ms)  # 等待 DOM 更新
        agent-browser snapshot  # 刷新
        try: agent-browser click @new-ref
    elif attempt == 3:
        try: agent-browser click [备用选择器]
    elif attempt == 4:
        try: agent-browser find "语义描述"
             agent-browser click @found-element
    else:
        try: agent-browser exec 'JS回退代码'

    if success: break
    else: screenshot + log error
```

### 状态变化等待
**⚠️ 优先使用条件等待而非固定等待**：

```bash
# ❌ 低效方式 - 固定等待
agent-browser wait 500 --session [session-name]

# ✅ 高效方式 - 条件等待（立即返回当条件满足时）
agent-browser wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") === "true"' --session [session-name]

# ✅ 高效方式 - 等待元素出现
agent-browser wait "[role=switch][aria-checked=true]" --session [session-name]
```

**仅在以下场景使用固定等待**（作为最后手段）：

| 场景 | 等待时间 | 说明 |
|------|----------|------|
| 主题切换后 | 300-500ms | CSS 变量和类名更新 |
| 语言切换后 | 500-800ms | i18n 文本重新渲染 |
| 模态框打开/关闭 | 300-500ms | 动画完成 |
| 下拉菜单展开 | 200-300ms | 动画完成 |
| 表单提交后 | 500-1000ms | API 响应和状态更新 |

## 截图策略

**⚠️ 最小化截图原则**：
| 节点 | 是否必须 | 用途 |
|------|----------|------|
| 初始状态 | ⚠️ 可选 | 仅首次建立基线时 |
| 失败点 | ✅ 必须 | 调试和分析 |
| 最终状态 | ⚠️ 可选 | 仅需视觉验证时 |

**每个测试最多 2 张截图**（初始 + 最终/失败）

截图命令：
```bash
agent-browser screenshot --session [session-name]
```

## 元素交互策略

agent-browser 的元素引用 (`@ref`) 可能在 snapshot 后失效。遇到点击/交互失败时，按以下顺序尝试：

### 1. 优先使用直接点击
```bash
agent-browser click "@ref" --session [session-name]
```

### 2. 失败后使用 CSS 选择器 + JavaScript
```bash
# 通过 aria-label 定位
agent-browser exec 'document.querySelector("[aria-label=\"Toggle dark mode\"]").click()' --session [session-name]

# 通过 role 定位
agent-browser exec 'document.querySelector("[role=\"switch\"]").click()' --session [session-name]

# 通过 data-testid 定位（如果有）
agent-browser exec 'document.querySelector("[data-testid=\"dark-mode-toggle\"]").click()' --session [session-name]
```

### 3. 输入框交互
```bash
# 聚焦并输入
agent-browser exec 'const el = document.querySelector("input[name=\"username\"]"); el.focus(); el.value = "test";' --session [session-name]
```

### 常见选择器参考
| 元素类型 | 选择器示例 |
|---------|-----------|
| 按钮 | `button[aria-label="..."]`, `button:contains("文本")` |
| 开关 | `[role="switch"]`, `[aria-checked]` |
| 输入框 | `input[name="..."]`, `input[placeholder="..."]` |
| 链接 | `a[href="..."]`, `a:contains("文本")` |
```

---

## 最佳实践

### 选择测试目标
- ✅ 优先选择**独立性强**的组件（不依赖复杂状态）
- ✅ 优先选择**可视化变化明显**的组件（容易验证）
- ⚠️ 避免依赖认证状态的组件作为首选测试目标

### 推荐的测试顺序
1. **简单 UI 组件**：DarkModeToggle、Tooltip、Logo 等
2. **独立功能组件**：GlobalSearch、FileTree 等
3. **需要状态的组件**：LoginForm、Settings 等（需要先设置好前置条件）

### 前置条件处理
- 登录测试：确保应用处于登出状态，或在脚本中包含登出步骤
- 设置测试：可能需要先导航到特定页面
- 数据相关测试：可能需要先创建测试数据

### 特殊交互处理

#### 遮罩层/Overlay 点击
遮罩层通常是半透明的覆盖层，CSS 选择器可能无法正确点击。使用坐标点击：
```bash
# 计算遮罩层可点击区域（通常在面板外侧）
agent-browser click --position "50,300" --session [session-name]
```

#### 动态生成元素
下拉菜单、模态框等动态元素在操作后需要刷新 snapshot：
```bash
agent-browser click @dropdown-button --session [session-name]
agent-browser snapshot --session [session-name]  # 刷新获取新元素
agent-browser click @menu-item --session [session-name]
```

#### 输入框交互
某些输入框需要先聚焦再输入：
```bash
agent-browser exec 'document.querySelector("input").focus()' --session [session-name]
agent-browser type "test input" --session [session-name]
```

---

## 测试脚本目录结构

```
nl-tests/
├── README.md                        # 说明文档
├── TESTING-PROMPT-TEMPLATE.md       # 本文件
└── src/
    └── components/
        ├── LoginForm.test.md
        ├── DarkModeToggle.test.md
        └── GlobalSearch.test.md
```

---

## AI Master 快捷指令

### 生成测试脚本
```
分析组件 [组件路径] 并在 nl-tests 目录下生成自然语言测试脚本
```

### 执行测试
```
执行 nl-tests/src/components/[组件名].test.md 中的测试脚本
```

### 批量执行
```
依次执行 nl-tests/src/components/ 下所有测试脚本并生成汇总报告
```

---

## ⚠️ 执行效率优化指南

### 核心优化原则

1. **批量验证**：将多个验证合并到单个 eval 调用
2. **条件等待**：用 `wait --fn` 替代 `wait [ms]`
3. **最小化 snapshot**：仅在 DOM 结构变化时刷新
4. **最小化截图**：每测试最多 2 张
5. **优先 JavaScript**：直接使用稳定的 JS 选择器

### 预定义 JavaScript 代码片段

**主题切换组件批量验证**：
```javascript
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme"),
  isVisible: document.querySelector("[role=switch]")?.offsetHeight > 0
})
```

**主题切换点击**：
```javascript
document.querySelector("[role=switch]").click()
```

**等待主题切换完成**：
```javascript
document.querySelector("[role=switch]").getAttribute("aria-checked") === "true"
```

### 测试报告简化

测试报告应简洁，使用结构化格式：
```markdown
## 测试报告：[组件名]

| 测试 | 状态 | 耗时 | 备注 |
|------|------|------|------|
| Test 1 | ✅ | 30s | - |
| Test 2 | ✅ | 45s | 使用JS回退 |

**总计**：6/6 通过，总耗时 3m 20s
```

避免冗长的详细描述，除非测试失败需要记录错误信息。

### TodoWrite 使用策略

- **仅在测试开始和结束时更新**
- **避免每个测试步骤都更新**
- **批量更新状态**

---

## ⚠️ 测试报告生成要求（重要）

### 必须生成的报告文件

每个组件测试**必须**生成以下报告：

1. **视觉回归报告**（JSON 格式）
   - 位置：`nl-tests/reports/[ComponentName]/`
   - 命名：`diff-[baseline-name]-report.json`

2. **测试摘要报告**（Markdown 格式）
   - 位置：`nl-tests/reports/[ComponentName]/summary.md`

### 视觉回归报告格式

每次执行 `visual-diff.js` 后会自动生成 `-report.json` 文件。确保：
- 基线对比命令使用 `--output` 参数指定报告位置
- 所有基线都要进行对比（不能跳过）

### 测试摘要报告格式

```markdown
# [ComponentName] 测试报告

## 执行信息
- 执行时间: [ISO timestamp]
- 总耗时: [Xm Xs]
- 会话名称: [session-name]

## 测试结果汇总

| 测试 | 状态 | 耗时 | 备注 |
|------|------|------|------|
| Test 1: xxx | ✅/❌ | Xs | - |
| Test 2: xxx | ✅/❌ | Xs | 使用JS回退 |

## 视觉回归结果

| 基线 | 差异率 | 阈值 | 结果 |
|------|--------|------|------|
| light-mode.png | 0% | 5% | ✅ |
| dark-mode.png | 0.5% | 5% | ✅ |

## 统计
- 功能测试: X/Y 通过
- 视觉回归: X/Y 通过
- 总工具调用: N 次
- 总截图数: N 张

## 失败详情（如有）
[失败测试的详细信息和截图路径]
```

### report_to_master 报告要求

测试完成后**必须**使用 `report_to_master` 工具向 AI Master 报告结果：

```javascript
// 使用 MCP 工具报告
report_to_master({
  from_session_id: "[当前会话ID]",
  from_project_path: "[项目路径]",
  type: "task_completed",
  priority: "normal",
  summary: "[组件名] 测试完成: X/Y 通过",
  details: {
    component: "[ComponentName]",
    testsTotal: N,
    testsPassed: N,
    testsFailed: N,
    visualRegressionResults: [
      { baseline: "xxx.png", diffPercent: N, passed: true/false }
    ],
    toolCalls: N,
    screenshots: N,
    duration: "Xm Xs",
    failedTests: ["test name if any"],
    reportPath: "nl-tests/reports/[ComponentName]/summary.md"
  }
})
```

---

## ⚠️ 测试超时与错误处理

### 单个测试超时设置

| 测试类型 | 最大时长 | 说明 |
|---------|----------|------|
| 简单验证（无登录） | 60s | 页面打开 + 单次验证 |
| 需要登录的测试 | 90s | 包含登录流程 |
| 复杂交互测试 | 120s | 多步骤操作 |
| 整个组件测试 | 10min | 所有测试用例总和 |

### 超时处理策略

1. **单个测试超时**：
   - 截图保存当前状态
   - 记录超时错误
   - 标记该测试为失败
   - **继续执行下一个测试**（不要中断整个流程）

2. **整体测试超时**：
   - 保存已完成测试的结果
   - 生成部分报告
   - 向 AI Master 报告超时情况

### 错误恢复策略

当测试遇到错误时：

```
1. 捕获错误并截图
2. 尝试关闭当前 agent-browser 会话
3. 如果是串行执行模式，尝试重新打开会话继续
4. 如果是独立执行模式，直接开始下一个测试
5. 记录错误详情到报告
```

---

## ⚠️ 测试进度日志

### 日志输出格式

在执行测试时，输出以下格式的进度日志：

```
[HH:MM:SS] 📋 开始测试: [ComponentName]
[HH:MM:SS] 🔄 Test 1/6: [测试名称] - 开始
[HH:MM:SS] ✅ Test 1/6: [测试名称] - 通过 (Xs)
[HH:MM:SS] 🔄 Test 2/6: [测试名称] - 开始
[HH:MM:SS] ❌ Test 2/6: [测试名称] - 失败: [错误原因]
[HH:MM:SS] 📸 视觉回归: light-mode.png - 0% 差异 ✅
[HH:MM:SS] 📊 测试完成: 5/6 通过, 总耗时 3m 20s
```

### 关键进度点

必须输出日志的节点：
1. 测试开始（组件名、测试数量）
2. 每个测试开始/结束（编号、名称、结果）
3. 视觉回归对比结果
4. 测试完成（汇总统计）

---

## 阶段 3：脚本质量控制与迭代改进

### 脚本质量评估标准

每个测试脚本应满足以下质量标准：

| 维度 | 评分标准 | 权重 |
|------|----------|------|
| **选择器稳定性** | 使用 data-testid > aria-label > 稳定CSS类 > 文本/位置 | 25% |
| **等待策略合理性** | 条件等待 > 固定等待；等待时间适当 | 20% |
| **断言充分性** | 覆盖功能验证 + 状态验证 + 边界条件 | 25% |
| **可维护性** | 结构清晰、命名规范、注释完整 | 15% |
| **执行效率** | 批量验证、最小化截图、合理并行 | 15% |

### 脚本质量检查清单

生成或审核脚本时，检查以下项目：

```markdown
## 选择器稳定性
- [ ] 避免使用脆弱选择器（nth-child、位置索引、动态ID）
- [ ] 优先使用 data-testid 或 aria-label
- [ ] 提供备用选择器和语义描述
- [ ] 不依赖具体的 CSS 类名（可能因样式重构变化）

## 等待策略
- [ ] 使用条件等待（wait --fn）而非固定等待
- [ ] 等待条件明确可验证
- [ ] 超时时间合理（不过长也不过短）
- [ ] 考虑网络延迟和动画时间

## 断言覆盖
- [ ] 包含正向测试（happy path）
- [ ] 包含负向测试（错误输入、边界条件）
- [ ] 验证 DOM 状态变化
- [ ] 验证数据持久化（如 localStorage）
- [ ] 验证 API 调用（如适用）

## 可维护性
- [ ] 测试名称清晰描述测试目的
- [ ] 步骤描述具体可执行
- [ ] 依赖关系明确标注
- [ ] 清理步骤完整

## 执行效率
- [ ] 使用批量验证（单次 eval 返回多个结果）
- [ ] 截图数量最小化（每测试 ≤2 张）
- [ ] 避免不必要的 snapshot 刷新
```

### 失败归因流程

测试失败时，按以下流程归因并决定后续行动：

```
测试失败
    │
    ▼
┌─────────────────────────────────────┐
│ 1. 是环境问题？                      │
│    - 服务未启动                      │
│    - 网络超时                        │
│    - 浏览器崩溃                      │
└─────────────────────────────────────┘
    │ 是 → 记录环境问题，重试测试
    │ 否
    ▼
┌─────────────────────────────────────┐
│ 2. 是脚本问题？                      │
│    - 选择器失效（UI 结构未变）        │
│    - 等待时间不足                    │
│    - 断言逻辑错误                    │
│    - 前置条件未满足                  │
└─────────────────────────────────────┘
    │ 是 → 修复脚本，更新版本
    │ 否
    ▼
┌─────────────────────────────────────┐
│ 3. 是产品 Bug？                      │
│    - 功能行为与预期不符              │
│    - UI 渲染异常                     │
│    - 性能问题导致超时                │
└─────────────────────────────────────┘
    │ 是 → 创建 Issue，标记测试为 blocked
    │ 否
    ▼
┌─────────────────────────────────────┐
│ 4. 是预期变更？                      │
│    - UI 设计更新                     │
│    - 功能逻辑调整                    │
└─────────────────────────────────────┘
    │ 是 → 更新脚本和基线
```

### 归因报告格式

失败归因后，在测试报告中添加：

```markdown
## 失败归因

| 失败测试 | 归因类型 | 根因分析 | 后续行动 |
|----------|----------|----------|----------|
| Test 2: xxx | 脚本问题 | 选择器 .btn-primary 被重命名为 .btn-main | 更新选择器 |
| Test 4: xxx | 产品Bug | 点击按钮无响应，控制台有 JS 错误 | Issue #123 |
| Test 5: xxx | 环境问题 | API 超时（网络波动） | 重试通过 |
```

### 脚本迭代触发条件

以下情况应触发脚本迭代更新：

| 触发条件 | 迭代类型 | 优先级 |
|----------|----------|--------|
| 连续 3 次 flaky（时好时坏） | 稳定性修复 | 高 |
| UI 结构/样式重构 | 选择器更新 | 高 |
| 新增功能需要覆盖 | 新增测试用例 | 中 |
| 执行时间 > 预估 2 倍 | 效率优化 | 中 |
| 发现未覆盖的边界条件 | 补充用例 | 低 |
| 代码可读性差 | 重构脚本 | 低 |

### 脚本版本管理

测试脚本通过 Git 版本控制，遵循以下规范：

1. **提交信息格式**：
   ```
   test(nl-tests): [action] [ComponentName] test script

   - [具体变更描述]
   - [变更原因]
   ```

   示例：
   ```
   test(nl-tests): fix DarkModeToggle flaky selector

   - Replace .toggle-btn with [role="switch"]
   - Previous selector was renamed in CSS refactor
   ```

2. **基线更新规范**：
   ```
   test(nl-tests): update [ComponentName] visual baselines

   - [变更的基线文件列表]
   - Reason: [UI 变更原因，如 "按钮圆角从 4px 改为 8px"]
   ```

### 脚本废弃策略

以下情况应考虑废弃脚本：

| 情况 | 行动 |
|------|------|
| 组件被删除 | 删除对应脚本和基线 |
| 组件完全重写 | 重新生成脚本 |
| 功能合并到其他组件 | 合并到对应脚本 |
| 连续 5 次修复仍 flaky | 重新评估测试策略 |

废弃时的 Git 提交：
```
test(nl-tests): remove [ComponentName] test script

- Component removed in commit [hash]
- Related baselines also removed
```

### Flaky 测试处理流程

当测试出现不稳定（时好时坏）情况：

1. **标记为 Flaky**：在脚本开头添加标记
   ```markdown
   > ⚠️ **FLAKY**: 此测试存在不稳定问题，正在调查中
   > - 首次发现: [日期]
   > - 失败率: ~30%
   > - 疑似原因: [描述]
   ```

2. **收集数据**：连续运行 5 次，记录每次结果

3. **分析根因**：
   - 检查是否是时序问题（等待不足）
   - 检查是否是资源竞争（并发访问）
   - 检查是否是外部依赖（网络、API）

4. **修复并验证**：修复后连续运行 10 次全部通过才解除 Flaky 标记

### 脚本 Review 检查点

新脚本或重大修改需要 Review，检查以下内容：

```markdown
## Review 检查清单

### 必须检查
- [ ] 脚本能在干净环境下独立运行
- [ ] 所有选择器都有备用方案
- [ ] 等待策略使用条件等待
- [ ] 测试覆盖正向和负向场景
- [ ] 清理步骤确保测试间不互相影响

### 建议检查
- [ ] 执行时间在预估范围内
- [ ] 截图数量最小化
- [ ] 日志输出便于调试
- [ ] 与现有脚本风格一致
```

