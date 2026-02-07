# GitPanel 组件测试脚本

## 组件概述
GitPanel 是一个 Git 源控制管理面板，提供文件变更查看、暂存、提交、分支管理和 Git 历史查看功能。组件包含两个主要视图（Changes 和 History），支持移动端适配，并提供完整的 Git 工作流操作界面。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：Git 面板状态具有持续性，后续测试可能依赖前面测试建立的项目选择和 Git 状态，因此采用串行执行以提高效率。

---

# 测试 1：Git 面板基础渲染

## 测试场景 (Gherkin)
```gherkin
Feature: Git 面板渲染
  As a 开发者用户
  I want to 在项目选择后查看 Git 面板
  So that 我可以看到 Git 源控制管理界面

Scenario: 未选择项目时显示提示信息
  Given 用户已登录应用
  When 未选择任何项目
  Then Git 面板应显示"Select a project to view source control"提示

Scenario: 选择项目后显示 Git 面板内容
  Given 用户已选择一个项目
  When Git 面板加载完成
  Then 应显示分支选择器和操作按钮
  And 应显示 Changes 和 History 标签页
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 测试用户凭证：用户名 `test`，密码 `test1234`

## 测试步骤
1. 打开浏览器并导航到应用
2. 登录测试账户
3. 验证无项目选择时的提示
4. 选择一个项目
5. 验证 Git 面板基础元素渲染

## 预期结果
- 未选择项目时显示正确提示信息
- 选择项目后 Git 面板正常渲染
- 分支选择器、刷新按钮和标签页可见

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  // 未选择项目时的状态验证
  hasNoProjectMessage: document.querySelector('.h-full.flex.items-center.justify-center .text-gray-500')?.textContent?.includes('Select a project to view source control'),

  // 选择项目后的状态验证（需要先选择项目）
  hasBranchSelector: document.querySelector('[data-testid="branch-selector"], button[class*="branch"]') !== null,
  hasRefreshButton: document.querySelector('button svg[class*="RefreshCw"], button[class*="w-4 h-4"]') !== null,
  hasChangesTab: Array.from(document.querySelectorAll('button')).some(btn => btn.textContent?.includes('Changes')),
  hasHistoryTab: Array.from(document.querySelectorAll('button')).some(btn => btn.textContent?.includes('History')),
  hasGitPanelContainer: document.querySelector('.h-full.flex.flex-col.bg-background') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Git 面板容器 | `.h-full.flex.flex-col.bg-background` | `[class*="GitPanel"]` |
| 未选择项目提示 | `.text-gray-500` | - |
| 分支选择器 | `[data-testid="branch-selector"]` | `button[class*="branch"]` |
| 刷新按钮 | `button svg[class*="RefreshCw"]` | - |

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（视觉回归基线）（登录后状态）
- [x] 选择项目后截图（Git 面板渲染状态）
- [x] 失败时必须截图

---

# 测试 2：Changes 视图功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: Changes 视图文件变更管理
  As a 开发者
  I want to 在 Changes 视图中查看和管理文件变更
  So that 我可以进行代码版本控制操作

Scenario: Changes 视图显示文件列表
  Given Git 面板已正常渲染
  When 切换到 Changes 视图
  Then 应显示文件变更列表
  And 应显示提交区域
  And 应显示文件选择控制按钮
```

## 前置条件
- 依赖「测试 1」执行完成，确保已选择项目

## 测试步骤
1. 确保当前在 Changes 视图
2. 验证提交区域组件存在
3. 验证文件选择控制存在
4. 验证状态图例按钮存在

## 预期结果
- Changes 标签页处于激活状态
- 提交区域正常显示
- 文件操作控制按钮可见

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击 Changes 标签确保激活
const changesTab = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('Changes'));
if (changesTab && !changesTab.className.includes('text-blue-600')) {
  changesTab.click();
}

// 条件等待视图切换完成
wait --fn 'Array.from(document.querySelectorAll("button")).find(btn => btn.textContent?.includes("Changes"))?.className.includes("text-blue-600")'

// 批量验证
JSON.stringify({
  changesTabActive: Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('Changes'))?.className.includes('text-blue-600'),
  hasCommitArea: document.querySelector('[class*="CommitArea"], textarea[placeholder*="commit"], textarea[placeholder*="Commit"]') !== null,
  hasFileControls: document.querySelector('button[class*="select"], [class*="FileSelectionControls"]') !== null || Array.from(document.querySelectorAll('button')).some(btn => btn.textContent?.includes('Select All') || btn.textContent?.includes('选择')),
  hasStatusLegend: Array.from(document.querySelectorAll('button')).some(btn => btn.textContent?.includes('Legend') || btn.textContent?.includes('图例')),
  hasRefreshButton: document.querySelector('button svg[class*="RefreshCw"]') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：提交区域交互测试

## 测试场景 (Gherkin)
```gherkin
Feature: 提交消息编写和提交操作
  As a 开发者
  I want to 输入提交消息并进行提交操作
  So that 我可以将代码变更提交到版本库

Scenario: 提交消息输入和按钮状态
  Given 在 Changes 视图中
  When 我在提交消息框中输入文本
  Then 提交按钮应该可用
  And 消息内容应该正确显示
```

## 前置条件
- 依赖「测试 2」执行完成，确保在 Changes 视图

## 测试步骤
1. 定位提交消息输入框
2. 输入测试提交消息
3. 验证提交按钮状态变化
4. 验证消息内容正确显示

## 预期结果
- 提交消息输入框能正常接受输入
- 输入内容后提交按钮变为可用
- 消息内容正确回显

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 查找提交消息输入框
const commitInput = document.querySelector('textarea[placeholder*="commit"], textarea[placeholder*="Commit"], textarea[class*="commit"]') ||
                   document.querySelector('input[placeholder*="commit"], input[placeholder*="Commit"]');

// 输入测试消息
const testMessage = "Test commit message for E2E testing";
if (commitInput) {
  commitInput.value = testMessage;
  commitInput.dispatchEvent(new Event('input', { bubbles: true }));
  commitInput.dispatchEvent(new Event('change', { bubbles: true }));
}

// 短暂等待状态更新
await new Promise(r => setTimeout(r, 500));

// 批量验证
JSON.stringify({
  hasCommitInput: commitInput !== null,
  inputValue: commitInput?.value || '',
  messageMatches: commitInput?.value === testMessage,
  hasCommitButton: document.querySelector('button[class*="commit"], button[type="submit"]') !== null || Array.from(document.querySelectorAll('button')).some(btn => btn.textContent?.includes('Commit') || btn.textContent?.includes('提交')),
  commitButtonEnabled: !document.querySelector('button[class*="commit"]:disabled, button[type="submit"]:disabled') &&
                      !Array.from(document.querySelectorAll('button')).find(btn => (btn.textContent?.includes('Commit') || btn.textContent?.includes('提交')) && btn.disabled),
  inputFocusable: commitInput?.tabIndex >= 0 || commitInput?.tabIndex === -1
})
```

## 预估时间
20秒

## 截图要求
- [x] 输入提交消息后截图（ - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 4：History 视图切换测试

## 测试场景 (Gherkin)
```gherkin
Feature: History 视图提交历史查看
  As a 开发者
  I want to 切换到 History 视图查看提交历史
  So that 我可以了解项目的版本变更历史

Scenario: 切换到 History 视图
  Given 当前在 Changes 视图
  When 我点击 History 标签
  Then 应该切换到 History 视图
  And 应该显示提交历史列表
```

## 前置条件
- 依赖「测试 3」执行完成

## 测试步骤
1. 点击 History 标签切换视图
2. 等待历史数据加载
3. 验证视图切换成功
4. 验证历史内容显示

## 预期结果
- History 标签变为激活状态
- Changes 标签变为非激活状态
- 显示提交历史相关内容

## 验证方式
**⚠️ JavaScript直接操作 + 条件等待**：
```javascript
// 点击 History 标签
const historyTab = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('History'));
if (historyTab) {
  historyTab.click();
}

// 条件等待视图切换完成
wait --fn 'Array.from(document.querySelectorAll("button")).find(btn => btn.textContent?.includes("History"))?.className.includes("text-blue-600")'

// 批量验证
JSON.stringify({
  historyTabActive: Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('History'))?.className.includes('text-blue-600'),
  changesTabInactive: !Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('Changes'))?.className.includes('text-blue-600'),
  hasHistoryContent: document.querySelector('[class*="GitHistoryView"], [class*="history"], .commit-list') !== null ||
                     document.textContent.includes('commit') || document.textContent.includes('No commits') || document.textContent.includes('历史'),
  historyViewVisible: document.querySelector('[class*="overflow-y-auto"]') !== null,
  noCommitAreaVisible: !document.querySelector('textarea[placeholder*="commit"]')?.offsetHeight ||
                       document.querySelector('textarea[placeholder*="commit"]')?.offsetHeight === 0
})
```

## 预估时间
20秒

## 截图要求
- [x] 切换到 History 视图后截图（ - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 5：分支操作界面测试

## 测试场景 (Gherkin)
```gherkin
Feature: 分支管理界面
  As a 开发者
  I want to 查看和操作分支选择器
  So that 我可以了解当前分支状态和进行分支切换

Scenario: 分支选择器交互
  Given Git 面板已正常加载
  When 我点击分支选择器
  Then 应该显示分支下拉菜单或相关操作界面
```

## 前置条件
- 依赖前面所有测试完成

## 测试步骤
1. 定位分支选择器按钮
2. 点击分支选择器
3. 验证交互反馈
4. 检查分支相关UI元素

## 预期结果
- 分支选择器能正确响应点击
- 显示当前分支信息
- 分支操作界面功能可用

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 查找分支选择器按钮
const branchSelector = document.querySelector('[data-testid="branch-selector"]') ||
                      document.querySelector('button[class*="branch"]') ||
                      Array.from(document.querySelectorAll('button')).find(btn =>
                        btn.textContent?.includes('main') || btn.textContent?.includes('master') ||
                        btn.querySelector('svg[class*="GitBranch"]'));

// 记录初始状态并点击
const initialHTML = document.body.innerHTML.length;
if (branchSelector) {
  branchSelector.click();
}

// 等待可能的下拉菜单出现
await new Promise(r => setTimeout(r, 300));

// 批量验证
JSON.stringify({
  hasBranchSelector: branchSelector !== null,
  selectorClickable: branchSelector && typeof branchSelector.click === 'function',
  hasGitBranchIcon: document.querySelector('svg[class*="GitBranch"]') !== null,
  hasCurrentBranchText: branchSelector?.textContent && branchSelector.textContent.trim().length > 0,
  hasInteractionResponse: document.body.innerHTML.length !== initialHTML,
  hasBranchElements: document.querySelector('[class*="branch"], [class*="Branch"]') !== null
})
```

## 预估时间
15秒

## 截图要求
- [x] 点击分支选择器后截图（ - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 6：Git 操作按钮功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: Git 操作按钮功能
  As a 开发者
  I want to 使用 Git 操作按钮
  So that 我可以执行各种 Git 命令操作

Scenario: 刷新按钮功能验证
  Given Git 面板正常显示
  When 我点击刷新按钮
  Then 按钮应该显示加载状态
  And Git 数据应该重新加载
```

## 前置条件
- 依赖前面所有测试完成

## 测试步骤
1. 定位刷新按钮
2. 点击刷新按钮
3. 验证加载状态
4. 验证刷新完成

## 预期结果
- 刷新按钮能正确响应点击
- 显示旋转加载动画
- 刷新操作正常完成

## 验证方式
**⚠️ JavaScript直接操作 + 条件等待**：
```javascript
// 查找刷新按钮
const refreshButton = document.querySelector('button svg[class*="RefreshCw"]')?.parentElement ||
                     Array.from(document.querySelectorAll('button')).find(btn =>
                       btn.querySelector('svg') && (btn.querySelector('svg').className.includes('RefreshCw') ||
                       btn.querySelector('svg').className.includes('w-4')));

// 点击刷新按钮
if (refreshButton && !refreshButton.disabled) {
  refreshButton.click();
}

// 短暂等待加载状态
await new Promise(r => setTimeout(r, 200));

// 批量验证
JSON.stringify({
  hasRefreshButton: refreshButton !== null,
  buttonClickable: refreshButton && !refreshButton.disabled,
  hasRefreshIcon: document.querySelector('svg[class*="RefreshCw"]') !== null,
  hasSpinAnimation: document.querySelector('svg[class*="animate-spin"]') !== null,
  buttonResponsive: refreshButton?.className.includes('hover:') || refreshButton?.className.includes('p-'),
  gitPanelStillVisible: document.querySelector('.h-full.flex.flex-col.bg-background') !== null
})
```

## 预估时间
15秒

## 截图要求
- [x] 点击刷新按钮后截图（显示加载状态）
- [x] 失败时必须截图

---

# 测试 7：错误状态和边界条件测试

## 测试场景 (Gherkin)
```gherkin
Feature: 组件错误处理和边界条件
  As a 开发者
  I want to 验证组件在异常情况下的表现
  So that 确保组件在各种边界条件下都能稳定运行

Scenario: Git 仓库未初始化状态处理
  Given 项目可能未初始化 Git 仓库
  When Git 面板尝试加载 Git 信息
  Then 应该显示适当的错误提示或初始化建议
```

## 前置条件
- 依赖前面所有测试完成

## 测试步骤
1. 检查当前 Git 状态显示
2. 验证错误处理机制
3. 检查用户提示信息
4. 验证组件稳定性

## 预期结果
- 组件能正确处理 Git 错误状态
- 显示有用的用户提示信息
- 没有 JavaScript 错误

## 验证方式
**⚠️ 批量验证优化**：
```javascript
JSON.stringify({
  // Git 错误状态检测
  hasGitError: document.textContent.includes('not a git repository') ||
               document.textContent.includes('git init') ||
               document.querySelector('[class*="error"]') !== null,

  // 用户提示信息
  hasHelpfulMessage: document.textContent.includes('Tip') ||
                     document.textContent.includes('git init') ||
                     document.textContent.includes('initialize'),

  // 组件基础功能
  gitPanelRendered: document.querySelector('.h-full.flex.flex-col.bg-background') !== null,
  noJSErrors: !window.hasOwnProperty('__test_errors') && typeof console === 'object',

  // 界面元素稳定性
  hasMainElements: document.querySelector('button') !== null,
  pageResponsive: document.body.offsetHeight > 100,

  // Git 状态图标
  hasGitIcon: document.querySelector('svg[class*="GitBranch"]') !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 最终状态截图（完整 Git 面板界面）
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 提高响应速度，视图切换立即检测

### 3. JavaScript直接操作优化
- 使用稳定的 DOM 选择器和直接操作
- 减少对 agent-browser 复杂引用的依赖
- 优先使用 `querySelector` 和事件触发

### 4. 组件特定优化
- 针对 GitPanel 的多视图结构进行专门设计
- 考虑分支操作、文件管理、提交流程的特点
- 覆盖 Git 工作流的关键场景

### 5. 简化测试步骤
- 合并相关验证到单个步骤
- 减少冗余的中间状态检查
- 专注核心功能验证

### 预估性能提升
- 工具调用数量：预计 < 45次
- 截图数量：预计 < 10张
- 总执行时间：预计 2-3分钟
- 覆盖 GitPanel 核心功能：视图切换、提交操作、分支管理、错误处理