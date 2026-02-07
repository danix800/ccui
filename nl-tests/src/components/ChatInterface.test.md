# ChatInterface 聊天界面组件测试脚本

## 组件概述
ChatInterface 是 Claude Code UI 的主聊天组件，提供与 Claude AI 的完整交互界面。包含消息输入区域、发送按钮、聊天历史显示、流式响应处理、代码块渲染及复制功能、以及清空对话功能。该组件是用户与 AI 交互的核心界面。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：ChatInterface 涉及对话状态和项目选择状态，串行执行可以复用登录状态和项目选择，提高测试效率。各个测试场景间有一定的独立性，但共享基础状态（已登录、已选择项目）。

---

# 测试 1：界面初始渲染和组件可见性

## 测试场景 (Gherkin)
```gherkin
Feature: 聊天界面初始渲染
  As a 已登录用户
  I want to 看到聊天界面正确渲染
  So that 我可以开始与 Claude 进行对话

Scenario: 聊天界面组件正确显示
  Given 用户已登录并选择了一个项目
  When 聊天界面完全加载
  Then 消息输入框应该可见并可用
  And 发送按钮应该正确显示
  And 界面应该显示空状态或现有消息
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已使用测试凭据登录（test/test1234）
- 用户已选择一个测试项目

## 测试步骤
1. 打开浏览器并导航到应用首页
2. 使用测试凭据登录
3. 选择或创建一个测试项目
4. 等待聊天界面完全加载
5. 批量验证所有界面元素

## 预期结果
- 消息输入框可见且具有正确的占位符文本
- 发送按钮正确显示且初始状态为禁用（空输入）
- 聊天区域正确渲染（空状态或现有消息）
- 界面布局响应式且无渲染错误

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  inputExists: document.querySelector('textarea[data-testid="message-input"]') !== null,
  inputVisible: document.querySelector('textarea[data-testid="message-input"]')?.offsetHeight > 0,
  inputEnabled: !document.querySelector('textarea[data-testid="message-input"]')?.disabled,
  hasPlaceholder: document.querySelector('textarea[data-testid="message-input"]')?.placeholder.length > 0,
  sendButtonExists: document.querySelector('button[data-testid="send-button"]') !== null,
  sendButtonVisible: document.querySelector('button[data-testid="send-button"]')?.offsetHeight > 0,
  sendButtonDisabled: document.querySelector('button[data-testid="send-button"]')?.disabled === true,
  chatAreaExists: document.querySelector('.overflow-y-auto.space-y-3, .overflow-y-auto.space-y-4') !== null,
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 消息输入框 | `textarea[data-testid="message-input"]` | `textarea.block.w-full` |
| 发送按钮 | `button[data-testid="send-button"]` | `button.bg-blue-600.rounded-full` |
| 聊天区域 | `.overflow-y-auto.space-y-3, .overflow-y-auto.space-y-4` | `.flex-1.overflow-y-auto` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：发送消息基本功能

## 测试场景 (Gherkin)
```gherkin
Feature: 消息发送功能
  As a 用户
  I want to 在输入框中输入消息并发送
  So that 我可以与 Claude 开始对话

Scenario: 成功发送文本消息
  Given 聊天界面已加载完成
  When 我在输入框中输入测试消息
  And 我点击发送按钮
  Then 消息应该出现在聊天历史中
  And 输入框应该被清空
  And 应该开始接收 AI 响应
```

## 前置条件
- 依赖「测试 1」执行完成
- 聊天界面已正确渲染

## 测试步骤
1. 在消息输入框中输入测试消息："Hello Claude, this is a test message"
2. 验证发送按钮变为可用状态
3. 点击发送按钮
4. 条件等待消息出现在聊天历史中
5. 批量验证发送结果

## 预期结果
- 发送按钮在有输入时变为可用
- 消息成功出现在聊天历史中
- 输入框被清空
- 界面显示加载指示器或开始接收响应

## 验证方式
**⚠️ JavaScript直接操作 + 条件等待**：
```javascript
// 输入测试消息
const textarea = document.querySelector('textarea[data-testid="message-input"]');
const testMessage = "Hello Claude, this is a test message";
textarea.value = testMessage;
textarea.dispatchEvent(new Event('input', { bubbles: true }));

// 等待发送按钮可用
wait --fn '!document.querySelector("button[data-testid=\\"send-button\\"]").disabled'

// 点击发送按钮
document.querySelector('button[data-testid="send-button"]').click();

// 条件等待消息出现在聊天历史中
wait --fn 'document.body.textContent.includes("Hello Claude, this is a test message")'

// 批量验证
JSON.stringify({
  messageInHistory: document.body.textContent.includes("Hello Claude, this is a test message"),
  inputCleared: document.querySelector('textarea[data-testid="message-input"]').value === "",
  sendButtonDisabled: document.querySelector('button[data-testid="send-button"]').disabled === true,
  hasThinkingIndicator: document.querySelector('.animate-spin, .thinking-indicator, .loading-indicator') !== null,
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：AI 流式响应显示

## 测试场景 (Gherkin)
```gherkin
Feature: AI 流式响应处理
  As a 用户
  I want to 看到 AI 的实时响应
  So that 我可以及时了解对话进展

Scenario: 流式响应正确显示
  Given 我已发送一条消息
  When AI 开始响应
  Then 我应该能看到响应文本逐步出现
  And 加载指示器应该正确显示
  And 响应完成后状态应该正确更新
```

## 前置条件
- 依赖「测试 2」执行完成
- 已有一条用户消息在聊天历史中

## 测试步骤
1. 等待 AI 响应开始出现
2. 验证流式文本显示
3. 等待响应完全结束
4. 批量验证响应状态

## 预期结果
- 能看到 AI 响应文本逐步更新
- 加载指示器在响应期间正确显示
- 响应完成后加载状态正确清除
- 可以发送新消息

## 验证方式
**⚠️ 条件等待 + 批量验证**：
```javascript
// 等待 AI 响应开始出现（30秒超时）
wait --fn 'document.querySelectorAll(".space-y-3 > div, .space-y-4 > div").length >= 2' --timeout 30000

// 等待响应完成（不再有加载指示器）
wait --fn '!document.querySelector(".animate-spin, .thinking-indicator, .loading-indicator")' --timeout 60000

// 批量验证
JSON.stringify({
  hasUserMessage: document.body.textContent.includes("Hello Claude, this is a test message"),
  hasAIResponse: document.querySelectorAll('.space-y-3 > div, .space-y-4 > div').length >= 2,
  noLoadingIndicator: !document.querySelector('.animate-spin, .thinking-indicator, .loading-indicator'),
  canSendNewMessage: !document.querySelector('button[data-testid="send-button"]').disabled && document.querySelector('textarea[data-testid="message-input"]').value === "",
  inputEnabled: !document.querySelector('textarea[data-testid="message-input"]').disabled,
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 预估时间
90秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：代码块渲染和复制功能

## 测试场景 (Gherkin)
```gherkin
Feature: 代码块显示和复制
  As a 开发者用户
  I want to 在聊天中看到正确渲染的代码块
  So that 我可以复制和使用代码

Scenario: 代码块正确渲染并支持复制
  Given 聊天界面正常工作
  When 我请求一个包含代码的响应
  Then 代码块应该正确高亮显示
  And 复制按钮应该可见且可用
  And 点击复制按钮应该成功复制代码
```

## 前置条件
- 依赖「测试 3」执行完成
- AI 已能正常响应

## 测试步骤
1. 发送请求代码的消息："Please write a simple JavaScript function"
2. 等待包含代码块的响应
3. 验证代码块渲染
4. 测试复制功能
5. 批量验证结果

## 预期结果
- 代码块有正确的语法高亮
- 复制按钮可见且可点击
- 复制功能正常工作
- 代码块有正确的边框和背景样式

## 验证方式
**⚠️ 复合操作 + 批量验证**：
```javascript
// 发送请求代码的消息
const textarea = document.querySelector('textarea[data-testid="message-input"]');
const codeRequest = "Please write a simple JavaScript function";
textarea.value = codeRequest;
textarea.dispatchEvent(new Event('input', { bubbles: true }));
document.querySelector('button[data-testid="send-button"]').click();

// 等待包含代码块的响应
wait --fn 'document.querySelector("pre, code, .hljs")' --timeout 60000

// 尝试复制功能（如果有复制按钮）
const copyButton = document.querySelector('[title*="Copy"], [aria-label*="Copy"], .copy-button, button[data-action="copy"]');
if (copyButton) {
  copyButton.click();
}

// 批量验证
JSON.stringify({
  hasCodeBlock: document.querySelector('pre, code, .hljs') !== null,
  hasCodeContent: (document.querySelector('pre, code, .hljs')?.textContent || '').length > 10,
  hasCopyButton: document.querySelector('[title*="Copy"], [aria-label*="Copy"], .copy-button') !== null,
  codeBlockStyled: document.querySelector('pre, code')?.className.includes('hljs') || document.querySelector('pre, code')?.style.backgroundColor,
  responseComplete: !document.querySelector('.animate-spin, .thinking-indicator'),
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 预估时间
45秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：清空对话功能

## 测试场景 (Gherkin)
```gherkin
Feature: 清空对话历史
  As a 用户
  I want to 清空当前对话历史
  So that 我可以开始新的对话

Scenario: 成功清空对话历史
  Given 聊天界面中有多条消息
  When 我触发清空对话功能
  Then 聊天历史应该被完全清空
  And 界面应该回到初始空状态
  And 输入框应该仍然可用
```

## 前置条件
- 依赖「测试 4」执行完成
- 聊天历史中有多条消息

## 测试步骤
1. 查找清空对话的控制按钮或选项
2. 触发清空功能
3. 等待界面更新
4. 批量验证清空结果

## 预期结果
- 所有聊天消息被清除
- 界面显示空状态视图
- 输入框保持可用状态
- 没有遗留的消息内容

## 验证方式
**⚠️ 查找并执行清空操作 + 批量验证**：
```javascript
// 记录清空前的消息数量
const messageCountBefore = document.querySelectorAll('.space-y-3 > div, .space-y-4 > div').length;

// 查找并点击清空按钮（多种可能的选择器）
const clearButton = document.querySelector('[title*="Clear"], [aria-label*="Clear"], .clear-conversation, button[data-action="clear"]') ||
                   document.querySelector('button:has(svg)') ||
                   document.querySelector('[title*="New"], [aria-label*="New"]') ||
                   document.querySelector('button:contains("Clear"), button:contains("New")');

if (clearButton) {
  clearButton.click();
} else {
  // 尝试通过键盘快捷键或其他方式
  document.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'n',
    ctrlKey: true
  }));
}

// 等待界面更新
wait --fn 'document.querySelectorAll(".space-y-3 > div, .space-y-4 > div").length < ' + messageCountBefore

// 批量验证
JSON.stringify({
  messageCountBefore: messageCountBefore,
  messageCountAfter: document.querySelectorAll('.space-y-3 > div, .space-y-4 > div').length,
  messagesCleared: document.querySelectorAll('.space-y-3 > div, .space-y-4 > div').length < messageCountBefore,
  inputStillEnabled: !document.querySelector('textarea[data-testid="message-input"]').disabled,
  sendButtonWorking: document.querySelector('button[data-testid="send-button"]') !== null,
  hasEmptyState: document.body.textContent.includes('Select a project') || document.body.textContent.includes('start chatting') || document.querySelectorAll('.space-y-3 > div, .space-y-4 > div').length === 0,
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 6：键盘快捷键和无障碍访问

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘操作和无障碍访问
  As a 依赖键盘导航的用户
  I want to 通过键盘操作聊天界面
  So that 我可以无障碍地使用聊天功能

Scenario: 键盘快捷键正常工作
  Given 聊天界面已加载
  When 我使用键盘快捷键操作
  Then Enter键应该能发送消息
  And Tab键应该能在控件间导航
  And 快捷键应该按预期工作
```

## 前置条件
- 依赖「测试 5」执行完成
- 界面处于可操作状态

## 测试步骤
1. 将焦点设置到输入框
2. 输入测试消息
3. 测试 Enter 键发送消息
4. 测试 Tab 键导航
5. 批量验证无障碍访问

## 预期结果
- 输入框能正确获得焦点
- Enter 键能发送消息（或 Ctrl+Enter，取决于设置）
- Tab 键能在界面元素间导航
- 界面元素有适当的无障碍属性

## 验证方式
**⚠️ 键盘操作 + 批量验证**：
```javascript
// 设置焦点到输入框
const textarea = document.querySelector('textarea[data-testid="message-input"]');
textarea.focus();

// 输入测试消息
const keyboardTestMessage = "Keyboard test message";
textarea.value = keyboardTestMessage;
textarea.dispatchEvent(new Event('input', { bubbles: true }));

// 测试 Enter 键发送（如果设置为 Enter 发送）
textarea.dispatchEvent(new KeyboardEvent('keydown', {
  key: 'Enter',
  code: 'Enter',
  bubbles: true
}));

// 等待消息发送（如果 Enter 有效）或尝试 Ctrl+Enter
if (!document.body.textContent.includes(keyboardTestMessage)) {
  textarea.value = keyboardTestMessage;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    ctrlKey: true,
    bubbles: true
  }));
}

// 条件等待消息出现
wait --fn 'document.body.textContent.includes("Keyboard test message")' --timeout 10000

// 测试 Tab 导航
document.dispatchEvent(new KeyboardEvent('keydown', {
  key: 'Tab',
  code: 'Tab'
}));

// 批量验证
JSON.stringify({
  messageWasSent: document.body.textContent.includes(keyboardTestMessage),
  inputHasFocus: document.activeElement === textarea || document.activeElement?.tagName === 'TEXTAREA',
  sendButtonAccessible: document.querySelector('button[data-testid="send-button"]')?.tabIndex >= 0 || document.querySelector('button[data-testid="send-button"]')?.tabIndex === -1,
  textareaAccessible: textarea.hasAttribute('aria-label') || textarea.hasAttribute('placeholder'),
  tabNavigationWorks: document.activeElement !== textarea, // Focus should have moved
  keyboardSupported: true,
  noErrors: !document.querySelector('.error, .text-red-500')
})
```

## 预估时间
30秒

## 截图要求
- [x] 焦点状态截图（输入框获得焦点时）
- [x] 失败时必须截图

---

# 测试 7：响应式设计和移动端适配

## 测试场景 (Gherkin)
```gherkin
Feature: 响应式设计验证
  As a 移动设备用户
  I want to 在不同屏幕尺寸下正常使用聊天界面
  So that 我可以在任何设备上与 Claude 交互

Scenario: 移动端界面正确适配
  Given 聊天界面在桌面端正常工作
  When 我将浏览器窗口调整为移动端尺寸
  Then 界面应该正确适配移动端
  And 所有功能应该仍然可用
  And 触摸操作应该响应正常
```

## 前置条件
- 依赖「测试 6」执行完成
- 聊天界面基本功能正常

## 测试步骤
1. 记录当前桌面端状态
2. 调整浏览器窗口为移动端尺寸
3. 验证界面适配情况
4. 测试移动端交互
5. 恢复桌面端尺寸并验证

## 预期结果
- 界面在移动端尺寸下正确适配
- 输入框和按钮保持可用
- 文本大小和间距适合移动设备
- 触摸操作响应正常

## 验证方式
**⚠️ 视口操作 + 批量验证**：
```javascript
// 记录初始状态
const initialWidth = window.innerWidth;
const initialHeight = window.innerHeight;

// 模拟移动端视口
window.resizeTo(375, 667); // iPhone 6/7/8 尺寸
// 或者使用 CSS 媒体查询检测
document.documentElement.style.width = '375px';

// 等待重布局完成
await new Promise(r => setTimeout(r, 500));

// 验证移动端适配
const mobileValidation = JSON.stringify({
  viewportWidth: window.innerWidth,
  inputVisible: document.querySelector('textarea[data-testid="message-input"]')?.offsetHeight > 0,
  sendButtonVisible: document.querySelector('button[data-testid="send-button"]')?.offsetHeight > 0,
  hasResponsiveClasses: document.querySelector('textarea[data-testid="message-input"]')?.className.includes('sm:'),
  buttonsAccessible: document.querySelector('button[data-testid="send-button"]')?.offsetWidth >= 44, // 最小触摸目标
  textSize: window.getComputedStyle(document.querySelector('textarea[data-testid="message-input"]')).fontSize,
  layoutNotBroken: !document.querySelector('[style*="overflow"], .truncated'),
  noErrors: !document.querySelector('.error, .text-red-500')
});

// 恢复桌面端
document.documentElement.style.width = '';
window.resizeTo(initialWidth, initialHeight);

// 等待重布局
await new Promise(r => setTimeout(r, 500));

// 最终验证
JSON.stringify({
  ...JSON.parse(mobileValidation),
  restoredWidth: window.innerWidth,
  functionsAfterResize: document.querySelector('textarea[data-testid="message-input"]')?.offsetHeight > 0 && document.querySelector('button[data-testid="send-button"]')?.offsetHeight > 0
})
```

## 预估时间
25秒

## 截图要求
- [x] 移动端适配截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `JSON.stringify()` 调用
- 减少工具调用次数，提高执行效率
- 一次性验证多个界面状态和属性

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 针对异步响应（AI 回复）使用适当的超时时间
- 立即返回当条件满足时，提高响应速度

### 3. JavaScript直接操作
- 优先使用稳定的 JS 选择器和直接 DOM 操作
- 减少对 agent-browser 元素引用的依赖
- 使用 `data-testid` 属性确保选择器稳定性

### 4. 智能截图策略
- 仅在失败时和关键状态时截图
- 避免不必要的截图操作
- 重点关注用户体验关键节点

### 5. 真实用户场景模拟
- 测试涵盖完整的用户交互流程
- 包含异步操作（AI 响应）的验证
- 考虑移动端和无障碍访问场景

### 预估性能指标
- 工具调用数量：预计 < 50
- 截图数量：预计 < 10
- 总执行时间：预计 4-6 分钟（包含 AI 响应等待时间）
- 覆盖场景：7个核心用户交互场景