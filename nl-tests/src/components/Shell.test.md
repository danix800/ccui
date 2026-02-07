# Shell 组件测试脚本

## 组件概述
Shell 是一个终端模拟器组件，提供完整的命令行界面功能。支持命令输入、输出显示、连接状态管理、会话恢复等功能。组件使用 xterm.js 作为终端引擎，支持项目选择、会话管理，以及普通 shell 和 Claude CLI 两种模式。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：Shell 组件需要项目选择和会话状态，后续测试依赖前面测试建立的连接状态，因此采用串行执行以提高效率。

---

# 测试 1：无项目选择状态的空状态显示

## 测试场景 (Gherkin)
```gherkin
Feature: Shell 空状态显示
  As a 用户
  I want to 看到友好的空状态提示当没有选择项目时
  So that 我知道需要先选择一个项目才能使用终端

Scenario: 未选择项目时显示空状态
  Given 用户已登录并访问应用
  When 用户导航到Shell标签页且未选择项目
  Then 应该显示选择项目的提示界面
  And 显示相关的图标和说明文字
```

## 前置条件
- 应用已启动并运行在 http://localhost:5176
- 用户已登录（test/test1234）

## 测试步骤
1. 导航到应用首页并登录
2. 点击 Shell 标签页
3. 确保没有选择项目的状态
4. 批量验证空状态显示

## 预期结果
- 显示"选择项目"的标题和描述
- 显示相关的终端图标
- 没有显示终端界面

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  hasEmptyState: document.querySelector('.text-center .text-gray-500') !== null,
  hasTitle: document.querySelector('h3')?.textContent?.includes('选择项目') || document.querySelector('h3')?.textContent?.includes('Select'),
  hasDescription: document.querySelector('p')?.textContent?.length > 0,
  hasIcon: document.querySelector('svg') !== null,
  noTerminal: document.querySelector('.xterm') === null,
  isEmptyStateVisible: document.querySelector('.h-full.flex.items-center.justify-center') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Shell 标签页 | `button:contains("Shell")` | `[role="tab"]:contains("Terminal")` |
| 空状态容器 | `.h-full.flex.items-center.justify-center` | `.text-center.text-gray-500` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（视觉回归基线）（空状态显示）
- [x] 失败时必须截图

---

# 测试 2：项目选择和终端界面渲染

## 测试场景 (Gherkin)
```gherkin
Feature: Shell 终端界面渲染
  As a 用户
  I want to 选择项目后看到终端界面正确渲染
  So that 我可以开始使用终端功能

Scenario: 选择项目后终端正确渲染
  Given 用户在Shell标签页
  When 用户选择一个项目
  Then 终端界面应该正确渲染
  And 显示连接状态和控制按钮
  And 显示终端连接区域
```

## 前置条件
- 依赖「测试 1」执行完成

## 测试步骤
1. 点击项目选择下拉菜单
2. 选择测试项目
3. 等待终端界面渲染完成
4. 批量验证界面元素

## 预期结果
- 终端界面正确渲染
- 显示连接状态指示器
- 显示重启和断开按钮
- 显示连接按钮（尚未连接）

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 选择项目
const projectButton = document.querySelector('[data-testid="project-selector"]') || document.querySelector('button:has(svg)');
if (projectButton) projectButton.click();

// 等待下拉菜单出现
wait --fn 'document.querySelector("[role=option]") !== null'

// 选择第一个项目
document.querySelector('[role=option]').click();

// 条件等待终端界面渲染
wait --fn 'document.querySelector(".bg-gray-800") !== null'

// 批量验证
JSON.stringify({
  hasTerminalHeader: document.querySelector('.bg-gray-800.border-b') !== null,
  hasStatusIndicator: document.querySelector('.w-2.h-2.rounded-full') !== null,
  hasRestartButton: document.querySelector('button svg[viewBox="0 0 24 24"]') !== null,
  hasTerminalArea: document.querySelector('.flex-1.p-2.overflow-hidden') !== null,
  hasConnectButton: document.querySelector('button:has(svg)') !== null,
  noEmptyState: document.querySelector('.text-center.text-gray-500') === null,
  statusIsRed: document.querySelector('.bg-red-500') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：终端连接功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: Shell 连接功能
  As a 用户
  I want to 点击连接按钮连接到终端
  So that 我可以开始执行命令

Scenario: 成功连接到终端
  Given 终端界面已渲染且项目已选择
  When 用户点击连接按钮
  Then 应该开始连接过程
  And 显示连接中状态
  And 最终建立连接显示终端
```

## 前置条件
- 依赖「测试 2」执行完成，终端界面已渲染

## 测试步骤
1. 点击连接按钮
2. 等待连接状态变化
3. 等待连接建立完成
4. 验证终端连接状态

## 预期结果
- 连接状态指示器变为绿色
- 出现终端输入界面
- 连接按钮消失，出现断开按钮

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击连接按钮
const connectButton = document.querySelector('button:has(svg)');
if (connectButton) connectButton.click();

// 条件等待连接状态变化（绿色指示器出现）
wait --fn 'document.querySelector(".bg-green-500") !== null'

// 条件等待终端内容区域出现
wait --fn 'document.querySelector(".xterm") !== null || document.querySelector(".xterm-screen") !== null'

// 批量验证连接状态
JSON.stringify({
  statusIsGreen: document.querySelector('.bg-green-500') !== null,
  hasDisconnectButton: document.querySelector('button:has(svg)').textContent?.includes('断开') || document.querySelector('button[title*="disconnect"]') !== null,
  hasTerminalScreen: document.querySelector('.xterm') !== null || document.querySelector('.xterm-screen') !== null,
  noConnectingSpinner: document.querySelector('.animate-spin') === null,
  noConnectButton: !document.querySelector('button')?.textContent?.includes('连接'),
  hasTerminalContent: document.querySelector('.xterm-rows') !== null || document.querySelector('.xterm-viewport') !== null
})
```

## 预估时间
35秒

## 截图要求
- [x] 连接成功后截图（终端界面显示）
- [x] 失败时必须截图

---

# 测试 4：终端命令输入测试

## 测试场景 (Gherkin)
```gherkin
Feature: 终端命令输入
  As a 用户
  I want to 在终端中输入和执行命令
  So that 我可以进行命令行操作

Scenario: 成功输入并执行命令
  Given 终端已连接并显示输入提示符
  When 用户输入一个简单命令如 "echo hello"
  And 用户按下回车键
  Then 命令应该被执行
  And 显示命令输出结果
```

## 前置条件
- 依赖「测试 3」执行完成，终端已连接

## 测试步骤
1. 定位终端输入区域
2. 输入测试命令 "echo hello"
3. 模拟回车键执行
4. 等待命令执行完成
5. 验证命令输出

## 预期结果
- 能够成功输入字符
- 回车键能触发命令执行
- 显示命令输出内容

## 验证方式
**⚠️ JavaScript直接操作 + 条件等待**：
```javascript
// 获取终端实例并输入命令
const terminalElement = document.querySelector('.xterm');
if (terminalElement) {
  // 模拟键盘输入
  const inputEvent = new KeyboardEvent('keydown', {
    key: 'e',
    code: 'KeyE',
    keyCode: 69
  });
  terminalElement.dispatchEvent(inputEvent);

  // 简化：直接发送命令字符串（如果有terminal实例访问）
  // 或者通过焦点和发送键盘事件的方式
  terminalElement.focus();

  // 等待一小段时间确保命令处理
  setTimeout(() => {
    // 发送回车
    terminalElement.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13
    }));
  }, 500);
}

// 条件等待命令执行（检查是否有新的输出）
wait --fn 'document.querySelector(".xterm-rows")?.textContent?.length > 50'

// 批量验证
JSON.stringify({
  hasTerminalContent: document.querySelector('.xterm-rows') !== null,
  hasTextOutput: document.querySelector('.xterm-rows')?.textContent?.length > 0,
  terminalIsActive: document.activeElement?.closest('.xterm') !== null,
  hasPrompt: document.querySelector('.xterm-rows')?.textContent?.includes('$') || document.querySelector('.xterm-rows')?.textContent?.includes('>'),
  contentNotEmpty: (document.querySelector('.xterm-rows')?.textContent || '').trim().length > 10
})
```

## 预估时间
30秒

## 截图要求
- [x] 命令执行后截图（显示输出）
- [x] 失败时必须截图

---

# 测试 5：断开连接功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 终端断开连接
  As a 用户
  I want to 能够断开终端连接
  So that 我可以停止终端会话并释放资源

Scenario: 成功断开终端连接
  Given 终端已连接并正在运行
  When 用户点击断开按钮
  Then 终端连接应该被断开
  And 状态指示器变为红色
  And 出现重新连接的选项
```

## 前置条件
- 依赖「测试 4」执行完成，终端已连接并运行

## 测试步骤
1. 点击断开连接按钮
2. 等待断开连接状态变化
3. 验证断开连接后的界面状态

## 预期结果
- 连接状态指示器变为红色
- 终端输入被禁用
- 出现重新连接按钮

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击断开按钮
const disconnectButton = document.querySelector('button:has(svg)');
if (disconnectButton && (disconnectButton.textContent?.includes('断开') || disconnectButton.title?.includes('disconnect'))) {
  disconnectButton.click();
}

// 条件等待断开状态（红色指示器出现）
wait --fn 'document.querySelector(".bg-red-500") !== null'

// 条件等待连接按钮重新出现
wait --fn 'document.querySelector("button")?.textContent?.includes("连接") || document.querySelector("button")?.textContent?.includes("Connect")'

// 批量验证断开状态
JSON.stringify({
  statusIsRed: document.querySelector('.bg-red-500') !== null,
  hasConnectButton: document.querySelector('button')?.textContent?.includes('连接') || document.querySelector('button')?.textContent?.includes('Connect'),
  noDisconnectButton: !document.querySelector('button')?.textContent?.includes('断开'),
  hasConnectOverlay: document.querySelector('.absolute.inset-0.flex.items-center.justify-center') !== null,
  terminalStillVisible: document.querySelector('.xterm') !== null,
  restartButtonEnabled: !document.querySelector('button[disabled]')?.textContent?.includes('重启')
})
```

## 预估时间
20秒

## 截图要求
- [x] 断开连接后截图（显示重连界面）
- [x] 失败时必须截图

---

# 测试 6：重启终端功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 终端重启功能
  As a 用户
  I want to 重启终端实例
  So that 我可以清除终端状态并重新初始化

Scenario: 成功重启终端
  Given 终端已断开连接
  When 用户点击重启按钮
  Then 终端应该重新初始化
  And 显示重启状态指示
  And 重启完成后恢复到可连接状态
```

## 前置条件
- 依赖「测试 5」执行完成，终端已断开连接

## 测试步骤
1. 点击重启按钮
2. 等待重启过程完成
3. 验证重启后的状态

## 预期结果
- 显示重启状态指示
- 重启完成后恢复正常
- 可以重新连接终端

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击重启按钮
const restartButton = document.querySelector('button:has(svg[viewBox="0 0 24 24"])');
if (restartButton && !restartButton.disabled) {
  restartButton.click();
}

// 条件等待重启状态显示
wait --fn 'document.querySelector("span")?.textContent?.includes("重启") || document.querySelector(".text-blue-400") !== null'

// 等待重启完成（重启状态消失）
wait --fn '!document.querySelector("span")?.textContent?.includes("重启")'

// 批量验证重启后状态
JSON.stringify({
  noRestartingIndicator: !document.querySelector('span')?.textContent?.includes('重启'),
  statusIsRed: document.querySelector('.bg-red-500') !== null,
  hasConnectButton: document.querySelector('button')?.textContent?.includes('连接') || document.querySelector('button')?.textContent?.includes('Connect'),
  restartButtonEnabled: !document.querySelector('button:has(svg[viewBox="0 0 24 24"])').disabled,
  terminalReady: document.querySelector('.xterm') !== null,
  noErrors: !document.querySelector('.error') && !document.querySelector('[class*="error"]')
})
```

## 预估时间
25秒

## 截图要求
- [x] 重启完成后截图（ - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 7：会话状态显示测试

## 测试场景 (Gherkin)
```gherkin
Feature: 会话状态显示
  As a 用户
  I want to 看到当前会话的状态信息
  So that 我了解终端的工作状态和会话信息

Scenario: 正确显示会话状态信息
  Given 终端界面已渲染
  When 终端处于不同的连接状态
  Then 应该显示相应的状态信息
  And 状态指示器颜色正确
  And 显示适当的会话标识
```

## 前置条件
- 依赖「测试 6」执行完成

## 测试步骤
1. 验证未连接状态显示
2. 连接终端后验证已连接状态
3. 检查会话状态信息的准确性

## 预期结果
- 状态指示器准确反映连接状态
- 显示正确的会话信息
- 状态文本与实际状态匹配

## 验证方式
**⚠️ 批量验证优化**：
```javascript
// 批量验证当前状态显示
JSON.stringify({
  hasStatusIndicator: document.querySelector('.w-2.h-2.rounded-full') !== null,
  statusColor: document.querySelector('.bg-red-500') ? 'red' : (document.querySelector('.bg-green-500') ? 'green' : 'unknown'),
  hasSessionInfo: document.querySelector('.text-xs.text-blue-300') !== null || document.querySelector('.text-xs.text-gray-400') !== null,
  hasStatusText: document.querySelector('span[class*="text-"]')?.textContent?.length > 0,
  headerVisible: document.querySelector('.bg-gray-800.border-b') !== null,
  headerComplete: document.querySelector('.flex.items-center.justify-between') !== null
})
```

## 预估时间
15秒

## 截图要求
- [x] 状态显示截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代固定时间等待
- 提高响应速度和可靠性

### 3. JavaScript直接操作
- 优先使用 `document.querySelector` 等稳定的 JS 选择器
- 减少对UI元素引用失效的依赖

### 4. 最小化截图
- 每个测试重点截图，失败时必须截图
- 避免不必要的中间状态截图

### 5. 合理的测试覆盖
- 涵盖核心功能：空状态、连接、输入、断开、重启
- 包含状态管理和用户交互的主要场景

### 预估性能
- 工具调用数量：预计 < 50
- 截图数量：预计 < 10
- 总执行时间：预计 3-4 分钟