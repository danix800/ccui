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

**验证前必须刷新 snapshot**：
```bash
agent-browser snapshot --session [session-name]
agent-browser exec 'document.querySelector(...) !== null' --session [session-name]
```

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

截图命名规范：`[组件名]-[测试编号]-[步骤]-[时间戳].png`

## 视觉回归测试
### 基线管理
- **首次运行**：截图保存为基线 `nl-tests/baselines/[组件名]/[测试名].png`
- **后续运行**：与基线对比，差异超过阈值则标记失败
- **基线更新**：当 UI 有意更改时，手动更新基线图片

### 对比命令示例
```bash
# 关键状态截图并保存为基线
agent-browser screenshot --session [session-name] --output "nl-tests/baselines/DarkModeToggle/light-mode-baseline.png"

# 后续测试中对比（使用 visual-diff.js 工具）
node nl-tests/tools/visual-diff.js \
  --baseline "nl-tests/baselines/DarkModeToggle/light-mode-baseline.png" \
  --current "current-screenshot.png" \
  --threshold 0.1 \
  --output "nl-tests/reports/visual-diff-report.png"
```

### 视觉验证节点
建议在以下关键节点进行视觉回归检查：
- 组件初始渲染状态
- 状态切换后（如深色/浅色模式）
- 交互反馈状态（hover、focus、active）
- 错误状态显示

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

**重要**：在以下场景必须增加等待时间，确保 DOM 完成更新：

| 场景 | 等待时间 | 说明 |
|------|----------|------|
| 主题切换后 | 300-500ms | CSS 变量和类名更新 |
| 语言切换后 | 500-800ms | i18n 文本重新渲染 |
| 模态框打开/关闭 | 300-500ms | 动画完成 |
| 下拉菜单展开 | 200-300ms | 动画完成 |
| 表单提交后 | 500-1000ms | API 响应和状态更新 |

等待命令：
```bash
agent-browser exec 'await new Promise(r => setTimeout(r, 500))' --session [session-name]
```

## 截图策略

测试过程中必须在以下节点截图：

| 节点 | 截图时机 | 用途 |
|------|----------|------|
| 初始状态 | 测试开始前 | 记录起始状态 |
| 关键操作 | 状态变化后 | 验证操作效果 |
| 验证点 | 断言执行前 | 对比预期结果 |
| 失败点 | 任何失败时 | 调试和分析 |
| 最终状态 | 测试结束时 | 确认最终结果 |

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
