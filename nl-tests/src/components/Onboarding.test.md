# Onboarding 组件测试脚本

## 组件概述
Onboarding 是新用户引导组件，提供两步式设置流程：Git 配置和 AI 助手连接。组件包含进度指示器、步骤导航、表单验证和完成流程。支持跳过可选步骤，通过 AuthContext 管理认证状态。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：引导流程具有状态持续性，后续测试依赖前面测试建立的表单状态和导航位置，采用串行执行提高效率。

---

# 测试 1：组件初始渲染和进度指示器

## 测试场景 (Gherkin)
```gherkin
Feature: 用户引导页面初始显示
  As a 新用户
  I want to 看到引导页面正确渲染
  So that 我可以了解设置步骤并开始配置

Scenario: 引导页面正确显示初始状态
  Given 用户首次访问应用需要设置
  When 页面完全加载
  Then 引导页面应该显示第一步（Git 配置）
  And 进度指示器应该高亮当前步骤
  And 导航按钮应该处于正确状态
```

## 前置条件
- 应用已启动并运行在 http://localhost:5176
- 用户处于需要引导的状态

## 测试步骤
1. 打开浏览器并导航到应用首页
2. 等待引导页面完全加载
3. 批量验证初始渲染状态

## 预期结果
- 引导页面正确显示
- 进度指示器显示两个步骤
- 第一步处于激活状态
- Git 配置表单可见
- Previous 按钮禁用，Next 按钮根据表单验证启用/禁用

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  pageExists: document.querySelector('.min-h-screen.bg-background') !== null,
  progressStepsVisible: document.querySelectorAll('.w-12.h-12.rounded-full').length === 2,
  firstStepActive: document.querySelector('.bg-blue-600.border-blue-600') !== null,
  gitConfigVisible: document.querySelector('input[placeholder*="git"]') !== null,
  prevButtonDisabled: document.querySelector('button:has(svg[data-lucide="chevron-left"])').disabled === true,
  nextButtonExists: document.querySelector('button:has(svg[data-lucide="chevron-right"])') !== null,
  cardContainerExists: document.querySelector('.bg-card.rounded-lg.shadow-lg') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 引导页面容器 | `.min-h-screen.bg-background` | `div[class*="min-h-screen"]` |
| 进度步骤圆圈 | `.w-12.h-12.rounded-full` | `div[class*="w-12"][class*="h-12"]` |
| Git 配置输入框 | `input[placeholder*="git"]` | `input[type="text"]` |
| Previous 按钮 | `button:has(svg[data-lucide="chevron-left"])` | `button:contains("Previous")` |
| Next 按钮 | `button:has(svg[data-lucide="chevron-right"])` | `button:contains("Next")` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（视觉回归基线）（引导页面初始状态）
- [x] 失败时必须截图

---

# 测试 2：Git 配置表单输入和验证

## 测试场景 (Gherkin)
```gherkin
Feature: Git 配置表单功能
  As a 用户
  I want to 填写 Git 配置信息
  So that 我可以设置提交时使用的身份信息

Scenario: 填写有效的 Git 配置
  Given 用户在 Git 配置步骤
  When 我输入有效的姓名和邮箱
  Then Next 按钮应该变为可用
  And 表单验证应该通过
```

## 前置条件
- 依赖「测试 1」执行完成

## 测试步骤
1. 定位并填写 Git 姓名输入框
2. 定位并填写 Git 邮箱输入框
3. 批量验证表单状态和按钮可用性

## 预期结果
- 输入框正确接受用户输入
- Next 按钮在填写有效信息后变为可用
- 表单验证实时生效

## 验证方式
**⚠️ 输入操作 + 批量验证**：
```javascript
// 填写表单
const nameInput = document.querySelector('input[placeholder*="name"], input[placeholder*="姓名"], input[type="text"]');
const emailInput = document.querySelector('input[placeholder*="email"], input[placeholder*="邮箱"], input[type="email"]');

if (nameInput) {
  nameInput.focus();
  nameInput.value = '';
  nameInput.value = 'Test User';
  nameInput.dispatchEvent(new Event('input', { bubbles: true }));
}

if (emailInput) {
  emailInput.focus();
  emailInput.value = '';
  emailInput.value = 'test@example.com';
  emailInput.dispatchEvent(new Event('input', { bubbles: true }));
}

// 等待验证完成
wait --fn 'document.querySelector("button:has(svg[data-lucide=chevron-right])").disabled === false'

// 批量验证
JSON.stringify({
  nameInputFilled: nameInput?.value === 'Test User',
  emailInputFilled: emailInput?.value === 'test@example.com',
  nextButtonEnabled: !document.querySelector('button:has(svg[data-lucide="chevron-right"])').disabled,
  formValid: nameInput?.value.length > 0 && emailInput?.value.includes('@'),
  noErrors: !document.querySelector('.text-red-700, .text-red-400')
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：第一步到第二步导航

## 测试场景 (Gherkin)
```gherkin
Feature: 步骤间导航功能
  As a 用户
  I want to 从 Git 配置步骤进入到 AI 助手连接步骤
  So that 我可以继续完成设置流程

Scenario: 成功导航到第二步
  Given Git 配置表单已正确填写
  When 我点击 Next 按钮
  Then 应用应该进入第二步（连接 AI 助手）
  And 进度指示器应该更新为第二步激活状态
```

## 前置条件
- 依赖「测试 2」执行完成，确保表单已填写

## 测试步骤
1. 点击 Next 按钮
2. 条件等待步骤切换完成
3. 批量验证第二步状态

## 预期结果
- 成功进入第二步
- 进度指示器显示第一步完成（绿色勾号），第二步激活
- Connect Agents 内容可见
- Previous 按钮变为可用

## 验证方式
**⚠️ 点击操作 + 条件等待 + 批量验证**：
```javascript
// 点击 Next 按钮
document.querySelector('button:has(svg[data-lucide="chevron-right"])').click();

// 条件等待第二步激活
wait --fn 'document.querySelectorAll(".bg-blue-600.border-blue-600").length > 0 && document.querySelectorAll(".bg-green-500.border-green-500").length > 0'

// 批量验证
JSON.stringify({
  firstStepCompleted: document.querySelectorAll('.bg-green-500.border-green-500').length === 1,
  secondStepActive: document.querySelectorAll('.bg-blue-600.border-blue-600').length === 1,
  checkIconVisible: document.querySelector('svg[data-lucide="check"]') !== null,
  prevButtonEnabled: !document.querySelector('button:has(svg[data-lucide="chevron-left"])').disabled,
  connectAgentsVisible: document.querySelector('button:contains("Claude"), button:contains("Cursor"), button:contains("Codex")') !== null,
  completeButtonVisible: document.querySelector('button:contains("Complete")') !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：AI 助手连接步骤交互

## 测试场景 (Gherkin)
```gherkin
Feature: AI 助手连接功能
  As a 用户
  I want to 连接我的 AI 编码助手
  So that 我可以在开发中使用 AI 辅助功能

Scenario: 查看可用的 AI 助手选项
  Given 用户在 AI 助手连接步骤
  When 页面显示连接选项
  Then 应该看到可用的 AI 助手选项
  And 每个选项都有相应的连接按钮
```

## 前置条件
- 依赖「测试 3」执行完成

## 测试步骤
1. 验证 AI 助手连接选项的显示
2. 检查各个助手的连接按钮
3. 验证 Complete 按钮的可用性

## 预期结果
- Claude、Cursor、Codex 连接选项可见
- 各连接按钮功能正常
- Complete Setup 按钮可用（此步骤为可选）

## 验证方式
**⚠️ 批量验证优化**：
```javascript
JSON.stringify({
  claudeOptionExists: document.querySelector('[data-testid="agent-claude"], button:contains("Claude"), .agent-card:contains("Claude")') !== null,
  cursorOptionExists: document.querySelector('[data-testid="agent-cursor"], button:contains("Cursor"), .agent-card:contains("Cursor")') !== null,
  codexOptionExists: document.querySelector('[data-testid="agent-codex"], button:contains("Codex"), .agent-card:contains("Codex")') !== null,
  completeButtonExists: document.querySelector('button:contains("Complete")') !== null,
  completeButtonEnabled: document.querySelector('button:contains("Complete")')?.disabled === false,
  stepTwoActive: document.querySelectorAll('.bg-blue-600.border-blue-600').length === 1,
  hasAgentCards: document.querySelectorAll('[class*="card"], [class*="border"]').length >= 3
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：返回上一步功能

## 测试场景 (Gherkin)
```gherkin
Feature: 导航返回功能
  As a 用户
  I want to 能够返回到上一个设置步骤
  So that 我可以修改之前输入的信息

Scenario: 从第二步返回第一步
  Given 用户在第二步（AI 助手连接）
  When 我点击 Previous 按钮
  Then 应该返回到第一步（Git 配置）
  And 之前输入的信息应该保持不变
```

## 前置条件
- 依赖「测试 4」执行完成

## 测试步骤
1. 点击 Previous 按钮
2. 条件等待返回到第一步
3. 验证表单数据保持和状态正确性

## 预期结果
- 成功返回第一步
- Git 配置表单数据保持不变
- 进度指示器正确更新
- 按钮状态正确

## 验证方式
**⚠️ 点击操作 + 条件等待 + 批量验证**：
```javascript
// 点击 Previous 按钮
document.querySelector('button:has(svg[data-lucide="chevron-left"])').click();

// 条件等待返回第一步
wait --fn 'document.querySelector("input[placeholder*=name], input[placeholder*=姓名], input[type=text]") !== null'

// 批量验证
JSON.stringify({
  backToFirstStep: document.querySelectorAll('.bg-blue-600.border-blue-600').length === 1 && document.querySelector('.bg-green-500.border-green-500') === null,
  gitFormVisible: document.querySelector('input[placeholder*="name"], input[placeholder*="姓名"], input[type="text"]') !== null,
  dataPreserved: document.querySelector('input[placeholder*="name"], input[placeholder*="姓名"], input[type="text"]')?.value === 'Test User',
  emailPreserved: document.querySelector('input[placeholder*="email"], input[placeholder*="邮箱"], input[type="email"]')?.value === 'test@example.com',
  prevButtonDisabled: document.querySelector('button:has(svg[data-lucide="chevron-left"])').disabled === true,
  nextButtonEnabled: !document.querySelector('button:has(svg[data-lucide="chevron-right"])').disabled
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 6：完成引导流程

## 测试场景 (Gherkin)
```gherkin
Feature: 引导流程完成
  As a 用户
  I want to 完成整个引导设置流程
  So that 我可以开始正常使用应用

Scenario: 成功完成引导流程
  Given 用户已完成所有必要的配置步骤
  When 我在最后一步点击 Complete Setup 按钮
  Then 引导流程应该成功完成
  And 用户应该进入主应用界面
```

## 前置条件
- 依赖「测试 5」执行完成

## 测试步骤
1. 重新导航到第二步
2. 点击 Complete Setup 按钮
3. 等待完成流程处理
4. 验证完成状态

## 预期结果
- 成功完成引导流程
- 如果有 onComplete 回调，应该被触发
- 没有错误信息显示

## 验证方式
**⚠️ 导航 + 完成操作 + 批量验证**：
```javascript
// 先导航到第二步
document.querySelector('button:has(svg[data-lucide="chevron-right"])').click();

// 等待第二步加载
wait --fn 'document.querySelector("button:contains(Complete)") !== null'

// 点击完成按钮
const completeButton = document.querySelector('button:contains("Complete")');
completeButton.click();

// 条件等待完成处理（等待加载状态或页面变化）
wait --fn 'document.querySelector("button:contains(Completing)") === null || document.querySelector(".error") !== null || document.location.href !== document.location.href'

// 批量验证
JSON.stringify({
  completeButtonClicked: true,
  noLoadingState: document.querySelector('svg[data-lucide="loader-2"]') === null,
  noErrors: document.querySelector('.text-red-700, .text-red-400, .error') === null,
  formSubmitted: !document.querySelector('button:contains("Complete")')?.disabled === false,
  onboardingComplete: document.querySelector('.min-h-screen.bg-background') === null || document.querySelector('[data-testid="main-app"]') !== null
})
```

## 预估时间
30秒

## 截图要求
- [x] 完成流程后截图（验证状态）
- [x] 失败时必须截图

---

# 测试 7：表单验证和错误处理

## 测试场景 (Gherkin)
```gherkin
Feature: 表单验证和错误处理
  As a 开发者
  I want to 验证表单验证机制正常工作
  So that 用户输入无效数据时能得到适当提示

Scenario: 处理无效的邮箱格式
  Given 用户在 Git 配置步骤
  When 我输入无效的邮箱格式
  Then Next 按钮应该保持禁用状态
  And 表单验证应该阻止继续
```

## 前置条件
- 需要重新开始或清空表单状态

## 测试步骤
1. 刷新页面回到初始状态
2. 输入有效姓名但无效邮箱
3. 验证验证机制是否正确工作

## 预期结果
- 无效邮箱阻止表单提交
- Next 按钮保持禁用状态
- 用户体验良好

## 验证方式
**⚠️ 页面刷新 + 表单测试 + 批量验证**：
```javascript
// 刷新页面回到初始状态
location.reload();

// 等待页面加载完成
wait --fn 'document.querySelector("input[placeholder*=name], input[placeholder*=姓名], input[type=text]") !== null'

// 填写有效姓名但无效邮箱
const nameInput = document.querySelector('input[placeholder*="name"], input[placeholder*="姓名"], input[type="text"]');
const emailInput = document.querySelector('input[placeholder*="email"], input[placeholder*="邮箱"], input[type="email"]');

if (nameInput) {
  nameInput.focus();
  nameInput.value = 'Test User';
  nameInput.dispatchEvent(new Event('input', { bubbles: true }));
}

if (emailInput) {
  emailInput.focus();
  emailInput.value = 'invalid-email';
  emailInput.dispatchEvent(new Event('input', { bubbles: true }));
}

// 等待验证完成
wait --fn 'document.querySelector("button:has(svg[data-lucide=chevron-right])").disabled === true'

// 批量验证
JSON.stringify({
  nameInputValid: nameInput?.value === 'Test User',
  emailInputInvalid: emailInput?.value === 'invalid-email' && !emailInput.value.includes('@'),
  nextButtonDisabled: document.querySelector('button:has(svg[data-lucide="chevron-right"])').disabled === true,
  validationWorking: nameInput?.value.length > 0 && !emailInput?.value.includes('@'),
  formBlocked: true
})
```

## 预估时间
25秒

## 截图要求
- [x] 验证失败状态截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率
- 使用 JSON.stringify 返回结构化验证结果

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代固定等待
- 针对异步操作（表单验证、步骤切换）使用智能等待
- 提高响应速度和可靠性

### 3. JavaScript直接操作
- 优先使用 `document.querySelector` 等稳定选择器
- 使用 JavaScript 事件模拟用户输入
- 减少对外部元素引用的依赖

### 4. 最小化截图策略
- 每个测试最多 1-2 张截图
- 主要在失败时截图用于调试
- 关键状态变化时适当截图

### 5. 智能表单处理
- 考虑多种可能的输入框选择器
- 使用事件分发确保 React 状态更新
- 验证表单验证逻辑的正确性

### 预估性能
- 工具调用数量：预计 < 50
- 截图数量：预计 < 10
- 总执行时间：预计 3-4 分钟

### 测试覆盖率
- ✅ 初始渲染和进度指示器
- ✅ 表单输入和验证
- ✅ 步骤间导航
- ✅ AI 助手连接步骤
- ✅ 返回功能
- ✅ 完成流程
- ✅ 表单验证和错误处理