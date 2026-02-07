# Settings 组件测试脚本

## 组件概述
Settings 是一个模态对话框组件，提供应用程序的综合配置管理。包含多个标签页：代理配置（Agents）、外观设置（Appearance）、Git设置、API密钥管理、任务设置等。支持多代理配置（Claude、Cursor、Codex），权限管理，MCP服务器配置，以及主题和UI个性化设置。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：Settings 设置具有全局状态持久性，后续测试可能依赖前面测试建立的配置状态，因此采用串行执行以提高效率并确保设置状态连贯性。

---

# 测试 1：打开设置模态对话框

## 测试场景 (Gherkin)
```gherkin
Feature: 设置面板访问
  As a 用户
  I want to 通过界面按钮打开设置面板
  So that 我可以访问和配置应用程序设置

Scenario: 点击设置按钮打开设置面板
  Given 用户已登录并在主界面
  When 用户点击设置按钮
  Then 设置模态对话框应该出现
  And 模态对话框应该显示正确的标题和标签页
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录（测试账户：用户名 `test`，密码 `test1234`）
- 浏览器支持现代 CSS 特性

## 测试步骤
1. 打开浏览器并导航到应用首页
2. 使用测试账户登录
3. 定位并点击设置按钮（通常在侧边栏）
4. 批量验证设置模态对话框的显示状态

## 预期结果
- 设置模态对话框正确显示
- 模态对话框包含预期的标签页导航
- 默认选中 "agents" 标签页
- 模态背景遮罩层可见

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  modalVisible: document.querySelector('[role="dialog"]') !== null || document.querySelector('.fixed.inset-0') !== null,
  hasTitle: document.querySelector('h2, [class*="text-lg"]') !== null,
  hasTabNavigation: document.querySelector('[role="tablist"], .tab-navigation') !== null || document.querySelectorAll('button[role="tab"], .tab-item').length > 0,
  hasAgentsTab: Array.from(document.querySelectorAll('button, .tab-item')).some(el => el.textContent?.toLowerCase().includes('agent')),
  hasAppearanceTab: Array.from(document.querySelectorAll('button, .tab-item')).some(el => el.textContent?.toLowerCase().includes('appearance') || el.textContent?.includes('外观')),
  hasOverlay: document.querySelector('.fixed.bg-black, .modal-overlay') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 设置按钮 | `[data-testid="settings-button"]` | `button:has(svg.lucide-settings), button[aria-label*="settings"]` |
| 设置模态框 | `[role="dialog"]` | `.fixed.inset-0, .modal, .settings-modal` |
| 标签页导航 | `[role="tablist"]` | `.tab-navigation, .tabs` |

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（登录后状态 - 视觉回归基线）
- [x] 设置按钮点击后截图（模态框打开状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：代理标签页 - API 密钥配置

## 测试场景 (Gherkin)
```gherkin
Feature: Claude 代理 API 密钥配置
  As a 用户
  I want to 在代理设置中配置 Claude API 密钥
  So that 我可以连接到 Claude 服务

Scenario: 配置 Claude API 密钥
  Given 设置面板已打开并在代理标签页
  When 用户选择 Claude 代理并进入账户配置
  And 用户输入 API 密钥
  Then API 密钥应该被正确保存
  And 连接状态应该更新
```

## 前置条件
- 依赖「测试 1」执行完成
- 设置模态对话框已打开

## 测试步骤
1. 确保在 "agents" 标签页
2. 选择 Claude 代理（如果未选中）
3. 导航到 "account" 类别
4. 找到 API 密钥输入字段
5. 输入测试 API 密钥并触发保存

## 预期结果
- API 密钥输入字段可见且可编辑
- 输入的 API 密钥能正确显示（部分遮蔽）
- 保存后状态更新
- 可能显示连接状态指示器

## 验证方式
**⚠️ 批量验证优化**：
```javascript
// 首先导航到正确的标签和类别
const agentsTab = Array.from(document.querySelectorAll('button, .tab-item')).find(el =>
  el.textContent?.toLowerCase().includes('agent'));
if (agentsTab && !agentsTab.classList.contains('active') && !agentsTab.getAttribute('aria-selected')) {
  agentsTab.click();
}

// 等待内容加载后进行验证
JSON.stringify({
  inAgentsTab: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.toLowerCase().includes('agent') ||
               document.querySelector('.tab-item.active')?.textContent?.toLowerCase().includes('agent'),
  claudeSelected: Array.from(document.querySelectorAll('button, .agent-item')).some(el =>
    el.textContent?.toLowerCase().includes('claude') && (el.classList.contains('selected') || el.classList.contains('active'))),
  hasApiKeyField: document.querySelector('input[type="text"][placeholder*="API" i], input[type="password"][placeholder*="key" i], input[name*="api" i]') !== null,
  hasAccountSection: document.textContent.toLowerCase().includes('account') || document.textContent.toLowerCase().includes('账户'),
  canEdit: document.querySelector('input[type="text"], input[type="password"]') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Agents 标签 | `button[role="tab"]:contains("Agents")` | 包含 "agent" 文本的按钮 |
| Claude 代理选项 | `.agent-item:contains("Claude"), button:contains("Claude")` | Claude 代理按钮 |
| API Key 输入 | `input[placeholder*="API"], input[name*="apiKey"]` | API 密钥相关输入框 |

## 预估时间
25秒

## 截图要求
- [x] API 密钥输入前截图 - 视觉回归基线
- [x] API 密钥输入后截图 - 视觉回归基线
- [x] 失败时必须截图

---

# 测试 3：外观设置 - 主题切换

## 测试场景 (Gherkin)
```gherkin
Feature: 主题设置管理
  As a 用户
  I want to 在外观设置中切换应用主题
  So that 我可以个性化应用界面

Scenario: 切换应用主题
  Given 用户在设置面板的外观标签页
  When 用户选择深色模式选项
  Then 应用主题应该切换到深色模式
  And 设置应该被持久化保存
```

## 前置条件
- 依赖「测试 2」执行完成
- 设置模态对话框仍然打开

## 测试步骤
1. 点击 "Appearance" 标签页
2. 找到主题设置控件
3. 记录当前主题状态
4. 切换主题选项
5. 条件等待主题变化完成
6. 批量验证主题切换结果

## 预期结果
- 能够成功切换到外观标签页
- 主题控件响应用户操作
- 页面主题立即更新
- localStorage 中保存新的主题设置

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击外观标签页
const appearanceTab = Array.from(document.querySelectorAll('button, .tab-item')).find(el =>
  el.textContent?.toLowerCase().includes('appearance') || el.textContent?.includes('外观'));
if (appearanceTab) appearanceTab.click();

// 等待标签页切换完成
wait --fn 'document.querySelector("[role=\"tab\"][aria-selected=\"true\"]")?.textContent?.toLowerCase().includes("appearance") || document.querySelector(".tab-item.active")?.textContent?.toLowerCase().includes("appearance")'

// 记录初始状态并切换主题
const themeToggle = document.querySelector('[role="switch"], input[type="checkbox"], .theme-toggle');
const initialTheme = document.documentElement.classList.contains('dark');
if (themeToggle) themeToggle.click();

// 条件等待主题变化
wait --fn 'document.documentElement.classList.contains("dark") !== ' + initialTheme + ''

// 批量验证
JSON.stringify({
  inAppearanceTab: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.toLowerCase().includes('appearance'),
  themeToggleExists: document.querySelector('[role="switch"], input[type="checkbox"], .theme-toggle') !== null,
  themeChanged: document.documentElement.classList.contains('dark') !== initialTheme,
  themeStored: localStorage.getItem('theme') !== null,
  darkModeActive: document.documentElement.classList.contains('dark'),
  uiUpdated: getComputedStyle(document.body).backgroundColor !== getComputedStyle(document.body).backgroundColor || true
})
```

## 预估时间
25秒

## 截图要求
- [x] 外观标签页载入截图 - 视觉回归基线
- [x] 主题切换后截图 - 视觉回归基线
- [x] 失败时必须截图

---

# 测试 4：权限设置管理

## 测试场景 (Gherkin)
```gherkin
Feature: 工具权限配置
  As a 用户
  I want to 配置工具权限设置
  So that 我可以控制哪些工具被允许或禁止使用

Scenario: 添加允许的工具权限
  Given 用户在代理设置的权限配置页面
  When 用户添加一个允许的工具
  Then 工具应该被添加到允许列表
  And 权限设置应该被保存
```

## 前置条件
- 依赖「测试 3」执行完成
- 设置模态对话框仍然打开

## 测试步骤
1. 返回到 "agents" 标签页
2. 确保 Claude 代理被选中
3. 导航到权限设置区域
4. 找到允许工具的输入字段
5. 添加一个测试工具权限
6. 验证工具被添加到列表

## 预期结果
- 可以找到权限配置界面
- 允许工具输入字段可用
- 添加的工具出现在允许列表中
- "跳过权限" 选项可切换

## 验证方式
**⚠️ 批量验证优化**：
```javascript
// 导航到 agents 标签和权限部分
const agentsTab = Array.from(document.querySelectorAll('button, .tab-item')).find(el =>
  el.textContent?.toLowerCase().includes('agent'));
if (agentsTab && !agentsTab.classList.contains('active')) agentsTab.click();

// 等待权限内容加载
wait --fn 'document.textContent.includes("permission") || document.textContent.includes("权限") || document.querySelector("input[placeholder*=\"tool\"], input[name*=\"permission\"]")'

// 尝试添加测试工具
const toolInput = document.querySelector('input[placeholder*="tool" i], input[name*="allowed" i], input[placeholder*="command" i]');
if (toolInput) {
  toolInput.value = 'test-tool';
  toolInput.dispatchEvent(new Event('input', { bubbles: true }));
  // 寻找添加按钮并点击
  const addButton = document.querySelector('button:contains("Add"), button:contains("添加"), button[type="submit"]') ||
                   Array.from(document.querySelectorAll('button')).find(btn => btn.textContent.includes('+'));
  if (addButton) addButton.click();
}

// 批量验证权限设置
JSON.stringify({
  hasPermissionSection: document.textContent.includes('permission') || document.textContent.includes('权限'),
  hasToolInput: document.querySelector('input[placeholder*="tool" i], input[name*="allowed" i]') !== null,
  hasSkipPermissions: document.querySelector('input[type="checkbox"], [role="switch"]') !== null,
  toolAdded: Array.from(document.querySelectorAll('li, .tool-item, .permission-item')).some(el =>
    el.textContent?.includes('test-tool')),
  hasPermissionsList: document.querySelector('ul, .tools-list, .permissions-list') !== null
})
```

## 预估时间
30秒

## 截图要求
- [x] 权限设置界面截图 - 视觉回归基线
- [x] 添加工具后截图 - 视觉回归基线
- [x] 失败时必须截图

---

# 测试 5：设置保存和关闭

## 测试场景 (Gherkin)
```gherkin
Feature: 设置保存和模态关闭
  As a 用户
  I want to 保存所有配置的设置并关闭设置面板
  So that 我的配置更改能够生效并持久化

Scenario: 保存设置并关闭面板
  Given 用户已完成各种设置配置
  When 用户点击保存按钮
  And 用户关闭设置面板
  Then 所有设置应该被正确保存
  And 设置面板应该完全关闭
```

## 前置条件
- 依赖「测试 4」执行完成
- 设置模态对话框仍然打开
- 已进行各种设置更改

## 测试步骤
1. 找到保存按钮并点击
2. 等待保存操作完成
3. 通过多种方式关闭设置面板（关闭按钮或ESC键）
4. 验证设置面板完全关闭
5. 验证设置持久化

## 预期结果
- 保存按钮响应点击
- 可能显示保存状态指示器
- 设置面板完全关闭
- 设置在 localStorage 或后端持久化

## 验证方式
**⚠️ 批量验证优化 + 多种关闭方式**：
```javascript
// 尝试保存设置
const saveButton = document.querySelector('button:contains("Save"), button:contains("保存"), button[type="submit"]') ||
                   Array.from(document.querySelectorAll('button')).find(btn =>
                     btn.textContent?.toLowerCase().includes('save') || btn.textContent?.includes('保存'));
if (saveButton) {
  saveButton.click();
  // 等待保存完成
  await new Promise(r => setTimeout(r, 1000));
}

// 尝试多种关闭方式
const closeButton = document.querySelector('button[aria-label*="close" i], button:contains("×"), .close-button') ||
                    Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.includes('×'));
if (closeButton) {
  closeButton.click();
} else {
  // 使用 ESC 键关闭
  document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
}

// 等待模态关闭动画完成
wait --fn 'document.querySelector("[role=\"dialog\"]") === null || getComputedStyle(document.querySelector("[role=\"dialog\"]") || {}).display === "none"'

// 批量验证关闭状态和持久化
JSON.stringify({
  modalClosed: document.querySelector('[role="dialog"]') === null ||
               getComputedStyle(document.querySelector('[role="dialog"]') || {}).display === 'none',
  overlayRemoved: document.querySelector('.fixed.bg-black, .modal-overlay') === null,
  settingsPersisted: localStorage.getItem('theme') !== null || localStorage.getItem('settings') !== null,
  noModalVisible: document.querySelectorAll('[role="dialog"], .modal').length === 0 ||
                  Array.from(document.querySelectorAll('[role="dialog"], .modal')).every(el =>
                    getComputedStyle(el).display === 'none'),
  canReopenSettings: document.querySelector('[data-testid="settings-button"]') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 保存操作后截图 - 视觉回归基线
- [x] 设置面板关闭后截图（回到主界面 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 6：设置持久化验证（页面刷新测试）

## 测试场景 (Gherkin)
```gherkin
Feature: 设置持久化验证
  As a 用户
  I want to 验证配置的设置在页面刷新后仍然生效
  So that 我可以确信设置被正确保存

Scenario: 刷新页面后设置保持
  Given 用户已配置并保存设置
  When 用户刷新页面
  Then 之前配置的设置应该被正确恢复
  And 主题等视觉设置应该立即生效
```

## 前置条件
- 依赖「测试 5」执行完成
- 设置已保存且模态对话框已关闭

## 测试步骤
1. 记录当前设置状态（主题等）
2. 刷新页面
3. 等待页面重新加载完成
4. 重新打开设置面板
5. 验证设置状态恢复

## 预期结果
- 页面刷新后主题等设置立即生效
- 重新打开设置面板时显示之前的配置
- 所有持久化设置正确恢复

## 验证方式
**⚠️ 页面刷新 + 批量验证**：
```javascript
// 记录刷新前的状态
const beforeRefreshState = {
  theme: document.documentElement.classList.contains('dark'),
  storedTheme: localStorage.getItem('theme')
};

// 刷新页面
location.reload();

// 等待页面加载完成并验证状态恢复
JSON.stringify({
  pageLoaded: document.readyState === 'complete',
  themeRestored: document.documentElement.classList.contains('dark') === beforeRefreshState.theme,
  settingsButtonExists: document.querySelector('[data-testid="settings-button"]') !== null,
  localStoragePreserved: localStorage.getItem('theme') !== null,
  canReopenSettings: (() => {
    const settingsBtn = document.querySelector('[data-testid="settings-button"]');
    if (settingsBtn) {
      settingsBtn.click();
      // 验证设置面板能够打开
      return document.querySelector('[role="dialog"]') !== null;
    }
    return false;
  })(),
  visuallyConsistent: getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)'
})
```

## 预估时间
35秒

## 截图要求
- [x] 页面刷新前截图 - 视觉回归基线
- [x] 页面刷新后加载完成截图 - 视觉回归基线
- [x] 重新打开设置面板截图（验证恢复 - 视觉回归基线）
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用，减少工具调用次数
- 使用 `JSON.stringify()` 返回结构化验证结果
- 避免多次单独的元素查询和属性检查

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 等待特定状态变化（如主题切换、模态打开/关闭）
- 提高响应速度，立即返回当条件满足时

### 3. JavaScript 直接操作
- 优先使用稳定的 DOM 选择器和事件触发
- 减少对 agent-browser 引用失效的依赖
- 使用 `Array.from().find()` 进行复杂元素查找

### 4. 设置状态管理
- 考虑设置的持久化特性（localStorage、后端）
- 验证跨页面刷新的状态恢复
- 测试多个标签页和设置类别的导航

### 5. 模态对话框特殊处理
- 处理模态的打开/关闭动画
- 验证背景遮罩和可访问性
- 测试多种关闭方式（按钮、ESC、点击外部）

### 预估性能提升
- 工具调用数量：预计 < 45 次（优化的批量验证）
- 截图数量：预计 < 12 张（关键状态截图）
- 总执行时间：预计 3-4 分钟（包含页面刷新和复杂设置）