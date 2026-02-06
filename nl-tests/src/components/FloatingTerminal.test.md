# FloatingTerminal 组件测试脚本

## 组件状态更新
**✅ 兼容确认**: 经测试验证，FloatingTerminal 组件在当前前端版本中完全兼容：
- Terminal 按钮存在且可点击 (位于项目页面的导航栏)
- 点击后正确显示浮动终端窗口
- 显示"Terminal input"文本框和所有窗口控制按钮
- 所有原有选择器仍然有效

## 组件概述
FloatingTerminal 是一个可拖拽、可调整大小的悬浮终端窗口组件。采用 macOS 风格的窗口控制按钮，支持最小化、最大化、关闭操作。集成 StandaloneShell 提供终端功能，支持位置和尺寸的持久化存储。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：FloatingTerminal 的状态（位置、大小）在测试间会被保持，适合串行执行以测试状态持久化功能。

---

# 测试 1：终端窗口打开和基本渲染

## 测试场景 (Gherkin)
```gherkin
Feature: 浮动终端打开
  As a 开发者用户
  I want to 打开浮动终端窗口
  So that 我可以在不离开当前界面的情况下使用终端

Scenario: 打开浮动终端
  Given 用户已登录并选择了一个项目
  When 触发打开终端的操作
  Then 应该显示浮动终端窗口
  And 应该显示 macOS 风格的窗口控制按钮
  And 应该显示终端内容区域
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 使用测试账户登录（用户名: `${test_username}`，密码: `${test_password}`）
- 已选择一个项目

## 测试步骤
1. 打开应用并登录
2. 选择一个测试项目
3. 找到并点击打开终端的按钮
4. 批量验证终端窗口渲染

## 预期结果
- 浮动终端窗口正确显示
- 显示 macOS 风格的红黄绿按钮
- 显示终端标题和项目名称
- 显示终端内容区域

## 验证方式
**批量验证优化（单次调用）**：
```javascript
// 首先尝试打开终端（如果存在打开按钮）
const terminalBtn = document.querySelector('button[title*="Terminal" i], button[aria-label*="Terminal" i]') ||
                    Array.from(document.querySelectorAll('button')).find(btn =>
                      btn.querySelector('svg[class*="Terminal"]') ||
                      btn.textContent?.toLowerCase().includes('terminal')
                    );
if (terminalBtn && !document.querySelector('.bg-gray-900.border.border-gray-600')) {
  terminalBtn.click();
}

// 条件等待终端窗口出现
wait --fn 'document.querySelector(".bg-gray-900.border.border-gray-600, [class*=\"bg-gray-900\"][class*=\"border-gray-600\"]") !== null'

// 批量验证
JSON.stringify({
  terminalVisible: document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]') !== null,
  hasCloseButton: document.querySelector('.bg-red-500, [class*="bg-red-500"]') !== null,
  hasMinimizeButton: document.querySelector('.bg-yellow-500, [class*="bg-yellow-500"]') !== null,
  hasMaximizeButton: document.querySelector('.bg-green-500, [class*="bg-green-500"]') !== null,
  hasTitleBar: document.querySelector('[class*="bg-gray-800"][class*="border-b"]') !== null,
  hasTerminalContent: document.querySelector('[class*="flex-1"][class*="min-h-0"], [class*="overflow-hidden"]') !== null,
  hasTerminalIcon: document.querySelector('svg[class*="Terminal"]') !== null
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|----------|-----------|---------|
| 终端窗口容器 | 深色背景的终端窗口 | `.bg-gray-900.border.border-gray-600` | `[class*="bg-gray-900"]` |
| 关闭按钮 | 红色圆形关闭按钮 | `.bg-red-500` | `button[title="Close"]` |
| 最小化按钮 | 黄色圆形最小化按钮 | `.bg-yellow-500` | `button[title*="Minimize"]` |
| 最大化按钮 | 绿色圆形最大化按钮 | `.bg-green-500` | `button[title*="Maximize"]` |
| 标题栏 | 可拖拽的标题栏区域 | `.bg-gray-800.border-b` | `[class*="cursor-grab"]` |

## 预估时间
30秒

## 截图要求
- [x] 终端打开后截图（初始状态）
- [x] 失败时必须截图

---

# 测试 2：窗口拖拽移动功能

## 测试场景 (Gherkin)
```gherkin
Feature: 窗口拖拽移动
  As a 用户
  I want to 拖拽移动终端窗口
  So that 我可以将窗口放置在屏幕的任意位置

Scenario: 拖拽标题栏移动窗口
  Given 浮动终端窗口已打开
  When 我在标题栏按下鼠标并拖动
  Then 窗口应该跟随鼠标移动
  And 新位置应该保存到本地存储
```

## 前置条件
- 依赖「测试 1」执行完成
- 终端窗口已打开且未最大化

## 测试步骤
1. 记录窗口初始位置
2. 模拟标题栏拖拽操作
3. 验证窗口位置变化
4. 验证位置持久化

## 预期结果
- 窗口随鼠标移动
- 位置变化后保存到 localStorage
- 窗口不会移出屏幕边界

## 验证方式
**JavaScript 模拟拖拽 + 批量验证**：
```javascript
const terminal = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
const titleBar = terminal?.querySelector('.bg-gray-800.border-b, [class*="bg-gray-800"][class*="border-b"]');

let testResult = { canDrag: false, positionChanged: false, positionSaved: false };

if (titleBar && terminal) {
  // 记录初始位置
  const initialLeft = terminal.style.left;
  const initialTop = terminal.style.top;

  // 模拟拖拽
  const rect = titleBar.getBoundingClientRect();
  const startX = rect.left + rect.width / 2;
  const startY = rect.top + rect.height / 2;

  titleBar.dispatchEvent(new MouseEvent('mousedown', {
    clientX: startX,
    clientY: startY,
    bubbles: true
  }));

  document.dispatchEvent(new MouseEvent('mousemove', {
    clientX: startX + 50,
    clientY: startY + 30,
    bubbles: true
  }));

  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

  // 等待状态更新
  await new Promise(r => setTimeout(r, 100));

  testResult.canDrag = true;
  testResult.positionChanged = terminal.style.left !== initialLeft || terminal.style.top !== initialTop;
  testResult.positionSaved = localStorage.getItem('floatingTerminalPosition') !== null;
}

JSON.stringify({
  ...testResult,
  hasLocalStorage: localStorage.getItem('floatingTerminalPosition') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：最小化和恢复功能

## 测试场景 (Gherkin)
```gherkin
Feature: 窗口最小化
  As a 用户
  I want to 最小化终端窗口
  So that 我可以暂时隐藏终端内容但保持窗口可见

Scenario: 最小化和恢复终端窗口
  Given 浮动终端窗口已打开
  When 我点击最小化按钮
  Then 终端内容区域应该隐藏
  And 只显示标题栏
  When 我再次点击最小化按钮
  Then 终端内容应该恢复显示
```

## 前置条件
- 依赖「测试 2」执行完成
- 终端窗口处于正常显示状态

## 测试步骤
1. 确认终端内容区域可见
2. 点击最小化按钮
3. 验证内容区域隐藏
4. 再次点击恢复
5. 验证内容区域恢复

## 预期结果
- 最小化后只显示标题栏
- 显示 "Terminal minimized" 提示
- 恢复后内容区域重新显示

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
const terminal = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
const minimizeBtn = terminal?.querySelector('.bg-yellow-500') ||
                    terminal?.querySelector('button[title*="Minimize" i]');

let testResult = { minimized: false, restored: false };

if (minimizeBtn) {
  // 检查初始状态
  const hasContentBefore = terminal.querySelector('[class*="flex-1"][class*="min-h-0"]') !== null;

  // 点击最小化
  minimizeBtn.click();
  await new Promise(r => setTimeout(r, 200));

  // 检查最小化状态
  const hasMinimizedText = terminal.textContent.includes('minimized');
  testResult.minimized = hasMinimizedText;

  // 点击恢复
  minimizeBtn.click();
  await new Promise(r => setTimeout(r, 200));

  // 检查恢复状态
  const hasContentAfter = terminal.querySelector('[class*="flex-1"][class*="min-h-0"]') !== null ||
                          !terminal.textContent.includes('minimized');
  testResult.restored = hasContentAfter;
}

JSON.stringify({
  canMinimize: testResult.minimized,
  canRestore: testResult.restored,
  minimizeButtonExists: minimizeBtn !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：最大化和还原功能

## 测试场景 (Gherkin)
```gherkin
Feature: 窗口最大化
  As a 用户
  I want to 最大化终端窗口
  So that 我可以获得更大的终端工作区域

Scenario: 最大化和还原终端窗口
  Given 浮动终端窗口处于正常大小
  When 我点击最大化按钮
  Then 窗口应该填满整个屏幕
  When 我再次点击最大化按钮
  Then 窗口应该恢复到之前的大小和位置
```

## 前置条件
- 依赖「测试 3」执行完成
- 终端窗口处于正常（非最大化）状态

## 测试步骤
1. 记录当前窗口大小和位置
2. 点击最大化按钮
3. 验证窗口填满屏幕
4. 再次点击还原
5. 验证恢复原始大小和位置

## 预期结果
- 最大化后窗口占满全屏
- 还原后恢复到之前的大小和位置

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
const terminal = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
const maximizeBtn = terminal?.querySelector('.bg-green-500') ||
                    terminal?.querySelector('button[title*="Maximize" i]');

let testResult = { maximized: false, restored: false };

if (maximizeBtn) {
  // 记录初始状态
  const initialWidth = terminal.style.width;
  const initialHeight = terminal.style.height;

  // 点击最大化
  maximizeBtn.click();
  await new Promise(r => setTimeout(r, 200));

  // 检查最大化状态
  const isFullScreen = terminal.style.width === '100vw' || terminal.style.height === '100vh' ||
                       terminal.classList.contains('rounded-none');
  testResult.maximized = isFullScreen;

  // 点击还原
  maximizeBtn.click();
  await new Promise(r => setTimeout(r, 200));

  // 检查还原状态
  const isRestored = terminal.style.width !== '100vw' && terminal.style.height !== '100vh';
  testResult.restored = isRestored;
}

JSON.stringify({
  canMaximize: testResult.maximized,
  canRestore: testResult.restored,
  maximizeButtonExists: maximizeBtn !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 最大化状态截图
- [x] 失败时必须截图

---

# 测试 5：窗口关闭功能

## 测试场景 (Gherkin)
```gherkin
Feature: 窗口关闭
  As a 用户
  I want to 关闭终端窗口
  So that 我可以在不需要时隐藏终端

Scenario: 关闭终端窗口
  Given 浮动终端窗口已打开
  When 我点击关闭按钮
  Then 终端窗口应该消失
  And 应该能够重新打开
```

## 前置条件
- 依赖「测试 4」执行完成
- 终端窗口处于打开状态

## 测试步骤
1. 确认终端窗口打开
2. 点击关闭按钮（红色按钮）
3. 验证窗口关闭
4. 尝试重新打开

## 预期结果
- 点击关闭按钮后窗口消失
- 可以重新打开终端

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
const terminal = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
const closeBtn = terminal?.querySelector('.bg-red-500') ||
                 terminal?.querySelector('button[title="Close"]');

let testResult = { closed: false, canReopen: false };

if (closeBtn) {
  // 点击关闭
  closeBtn.click();
  await new Promise(r => setTimeout(r, 200));

  // 检查是否关闭
  const terminalAfterClose = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
  testResult.closed = terminalAfterClose === null;

  // 尝试重新打开
  const terminalBtn = document.querySelector('button[title*="Terminal" i], button[aria-label*="Terminal" i]') ||
                      Array.from(document.querySelectorAll('button')).find(btn =>
                        btn.querySelector('svg[class*="Terminal"]')
                      );
  if (terminalBtn) {
    terminalBtn.click();
    await new Promise(r => setTimeout(r, 300));
    const terminalAfterReopen = document.querySelector('.bg-gray-900.border.border-gray-600, [class*="bg-gray-900"][class*="rounded-lg"]');
    testResult.canReopen = terminalAfterReopen !== null;
  }
}

JSON.stringify({
  canClose: testResult.closed,
  canReopen: testResult.canReopen,
  closeButtonExists: closeBtn !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

## 视觉回归检查点
| 节点 | 基线文件 | 阈值 | 说明 |
|------|----------|------|------|
| 初始打开状态 | `initial-open.png` | 0.05 | 终端窗口打开时的完整界面 |
| 最小化状态 | `minimized.png` | 0.05 | 最小化后只显示标题栏 |
| 最大化状态 | `maximized.png` | 0.08 | 最大化后填满屏幕 |
| 拖拽后位置 | `dragged-position.png` | 0.08 | 拖拽移动后的新位置 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 点击关闭 | `agent-browser click @ref` | `document.querySelector('.bg-red-500').click()` | 2 | 200ms |
| 点击最小化 | `agent-browser click @ref` | `document.querySelector('.bg-yellow-500').click()` | 2 | 200ms |
| 点击最大化 | `agent-browser click @ref` | `document.querySelector('.bg-green-500').click()` | 2 | 200ms |
| 拖拽标题栏 | JavaScript 模拟 | MouseEvent 序列 | 1 | 100ms |

## 优化策略应用总结

### 1. 批量验证策略
- 所有窗口状态验证合并到单个 `eval` 调用
- 减少工具调用次数

### 2. JavaScript 模拟复杂交互
- 拖拽操作使用 MouseEvent 序列模拟
- 窗口控制按钮使用直接 DOM 操作

### 3. 条件等待替代固定等待
- 使用 `wait --fn` 等待窗口状态变化
- 最小化固定等待时间

### 4. 最小化截图
- 每个测试最多1张截图
- 仅在关键状态变化和失败时截图

### 预估性能
- 工具调用数量：预计 < 25次
- 截图数量：预计 < 5张
- 总执行时间：预计 2-3分钟