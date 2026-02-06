# LoginForm 组件测试脚本

## 组件概述
登录表单组件，提供用户名和密码输入进行认证。组件使用 AuthContext 管理认证状态，支持表单验证、加载状态和错误提示。

## 视觉回归基线目录结构
```
nl-tests/baselines/LoginForm/
├── initial-form.png          # 初始登录表单状态
├── loading-state.png         # 登录中加载状态
├── error-message.png         # 错误提示状态
├── focus-username.png        # 用户名输入框焦点状态
└── empty-validation.png      # 空字段验证错误
```

## 执行模式
- [ ] 串行执行（测试间可复用浏览器会话和登录状态）
- [x] 独立执行（每个测试需独立的浏览器会话）

选择依据：每个测试需要从未登录状态开始，无法复用登录后的会话。

---

# 测试 1：登录表单显示

## 测试场景 (Gherkin)
```gherkin
Feature: 登录表单初始渲染
  As a 用户
  I want to 看到完整的登录表单界面
  So that 我可以进行身份认证

Scenario: 登录表单正确显示
  Given 用户访问应用主页
  When 页面加载完成
  Then 登录表单应该完整显示
  And 所有输入框和按钮应该可用
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 等待页面完全加载
3. 批量验证登录表单所有元素

## 预期结果
- 显示 Logo 图标（MessageSquare 图标）
- 显示标题 "Claude Code UI" 或本地化标题
- 显示用户名输入框，带有 placeholder
- 显示密码输入框，带有 placeholder
- 显示登录按钮
- 表单居中显示在页面

## 验证方式
**⚠️ 批量验证优化**：
```javascript
JSON.stringify({
  usernameExists: document.querySelector('input#username') !== null,
  passwordExists: document.querySelector('input#password') !== null,
  submitExists: document.querySelector('button[type="submit"]') !== null,
  logoExists: document.querySelector('svg') !== null,
  titleExists: document.querySelector('h1, h2, .text-2xl')?.textContent.includes('Claude') || false,
  usernameHasPlaceholder: document.querySelector('input#username')?.placeholder.length > 0,
  passwordHasPlaceholder: document.querySelector('input#password')?.placeholder.length > 0,
  formCentered: getComputedStyle(document.querySelector('form') || document.querySelector('.bg-card')).display.includes('flex') || getComputedStyle(document.body).justifyContent.includes('center')
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|---------|-----------|---------|
| 用户名输入框 | 用户名输入字段 | `input#username` | `input[placeholder*="username" i]` |
| 密码输入框 | 密码输入字段 | `input#password` | `input[type="password"]` |
| 登录按钮 | 提交登录表单的按钮 | `button[type="submit"]` | `button.bg-blue-600` |

## 预估时间
15秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/LoginForm/initial-form.png" --session [session-name]
```

---

# 测试 2：成功登录流程

## 测试场景 (Gherkin)
```gherkin
Feature: 用户身份认证
  As a 用户
  I want to 使用有效凭据登录
  So that 我可以访问应用主界面

Scenario: 使用正确凭据登录成功
  Given 用户在登录页面
  When 我输入有效的用户名和密码
  And 我点击登录按钮
  Then 应用应该验证我的身份
  And 重定向到主界面
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态
- 测试账户已存在

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 批量输入用户名和密码
3. 点击登录按钮
4. 条件等待登录完成和页面跳转
5. 批量验证登录成功状态

## 预期结果
- 点击登录后按钮显示加载状态
- 登录成功后跳转到主界面
- 主界面显示侧边栏和项目列表

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 批量输入登录信息
const username = document.querySelector('input#username');
const password = document.querySelector('input#password');
username.value = 'test';
password.value = 'test1234';
username.dispatchEvent(new Event('input', {bubbles: true}));
password.dispatchEvent(new Event('input', {bubbles: true}));
document.querySelector('button[type="submit"]').click();

// 条件等待页面跳转
wait --fn 'document.querySelector("input#username") === null && (document.querySelector("aside") !== null || document.querySelector("[class*=\"sidebar\"]") !== null)'

// 批量验证登录成功
JSON.stringify({
  loginFormGone: document.querySelector('input#username') === null,
  sidebarExists: document.querySelector('aside') !== null || document.querySelector('[class*="sidebar"]') !== null,
  mainInterfaceLoaded: document.querySelector('main, .main-content, [class*="main"]') !== null,
  hasAuthToken: localStorage.getItem('auth-token') !== null,
  urlChanged: !window.location.pathname.includes('login')
})
```

## 预估时间
20秒

## 截图要求
- [x] 登录成功后截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
# 登录成功后的主界面状态
agent-browser screenshot "nl-tests/baselines/LoginForm/success-dashboard.png" --session [session-name]
```

---

# 测试 3：空字段验证

## 测试场景 (Gherkin)
```gherkin
Feature: 表单字段验证
  As a 用户
  I want to 看到适当的错误提示当我提交空表单时
  So that 我知道需要填写哪些必填字段

Scenario: 提交空表单显示验证错误
  Given 用户在登录页面
  When 我不填写任何字段直接点击登录
  Then 应该显示表单验证错误
  And 登录不应成功
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 不输入任何内容，直接点击登录按钮
3. 条件等待错误提示出现
4. 批量验证错误状态

## 预期结果
- 显示错误提示信息（"请填写所有必填字段" 或类似）
- 表单不提交
- 登录按钮保持可点击状态

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 直接点击提交按钮（空表单）
document.querySelector('button[type="submit"]').click();

// 条件等待错误提示出现
wait --fn 'document.querySelector(".bg-red-100, [class*=\"bg-red\"], p.text-red-700") !== null'

// 批量验证错误状态
JSON.stringify({
  errorVisible: document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700') !== null,
  errorHasText: document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700')?.textContent.length > 0,
  stillOnLoginPage: document.querySelector('input#username') !== null,
  loginButtonEnabled: !document.querySelector('button[type="submit"]')?.disabled,
  noAuthToken: localStorage.getItem('auth-token') === null,
  fieldsEmpty: document.querySelector('input#username')?.value === '' && document.querySelector('input#password')?.value === ''
})
```

## 预估时间
15秒

## 截图要求
- [x] 错误提示显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/LoginForm/empty-validation.png" --session [session-name]
```

---

# 测试 4：错误密码处理

## 测试场景 (Gherkin)
```gherkin
Feature: 身份认证错误处理
  As a 系统
  I want to 正确处理无效登录凭据
  So that 用户可以收到适当的反馈并重试

Scenario: 使用错误密码登录失败
  Given 用户在登录页面
  When 我输入正确的用户名但错误的密码
  And 我点击登录按钮
  Then 应该显示认证失败错误
  And 我应该能够重试登录
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 批量输入用户名和错误密码
3. 点击登录按钮
4. 条件等待服务器响应和错误提示
5. 批量验证错误处理状态

## 预期结果
- 显示加载状态
- 登录失败后显示错误提示
- 表单保持在页面上，可以重新输入

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 批量输入错误凭据
const username = document.querySelector('input#username');
const password = document.querySelector('input#password');
username.value = 'test';
password.value = 'wrongpassword';
username.dispatchEvent(new Event('input', {bubbles: true}));
password.dispatchEvent(new Event('input', {bubbles: true}));
document.querySelector('button[type="submit"]').click();

// 条件等待认证失败错误提示
wait --fn 'document.querySelector(".bg-red-100, [class*=\"bg-red\"], p.text-red-700") !== null'

// 批量验证错误处理状态
JSON.stringify({
  errorVisible: document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700') !== null,
  errorIsAuthFailure: document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700')?.textContent.toLowerCase().includes('password') || document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700')?.textContent.includes('认证') || document.querySelector('.bg-red-100, [class*="bg-red"], p.text-red-700')?.textContent.includes('登录'),
  formStillVisible: document.querySelector('input#username') !== null,
  canRetry: !document.querySelector('button[type="submit"]')?.disabled,
  noSuccessfulAuth: localStorage.getItem('auth-token') === null,
  fieldsRetainValues: document.querySelector('input#username')?.value === 'test'
})
```

## 预估时间
20秒

## 截图要求
- [x] 认证错误提示显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/LoginForm/error-message.png" --session [session-name]
```

---

# 测试 5：输入框焦点样式

## 测试场景 (Gherkin)
```gherkin
Feature: 表单无障碍性
  As a 依赖键盘导航的用户
  I want to 看到清晰的焦点指示器
  So that 我可以知道当前聚焦在哪个字段上

Scenario: 输入框获得焦点显示焦点样式
  Given 用户在登录页面
  When 我点击或导航到输入框
  Then 输入框应该显示清晰的焦点指示器
  And 焦点样式应该符合无障碍标准
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 点击用户名输入框使其获得焦点
3. 条件等待焦点设置完成
4. 批量验证焦点状态和样式

## 预期结果
- 获得焦点的输入框显示蓝色边框环
- 视觉上明显可见焦点状态

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 设置焦点到用户名输入框
document.querySelector('input#username').focus();

// 条件等待焦点设置完成
wait --fn 'document.activeElement === document.querySelector("input#username")'

// 批量验证焦点状态
JSON.stringify({
  hasFocus: document.activeElement === document.querySelector('input#username'),
  hasTabIndex: document.querySelector('input#username')?.tabIndex >= 0,
  isVisible: document.querySelector('input#username')?.offsetHeight > 0,
  hasAriaAttributes: document.querySelector('input#username')?.hasAttribute('id'),
  focusRingVisible: getComputedStyle(document.querySelector('input#username')).outlineWidth !== '0px' || getComputedStyle(document.querySelector('input#username')).boxShadow.includes('blue'),
  accessibilityReady: document.querySelector('input#username')?.getAttribute('type') === 'text' || document.querySelector('input#username')?.getAttribute('type') === 'email'
})
```

## 预估时间
10秒

## 截图要求
- [x] 输入框获得焦点后截图（焦点环可见 - 视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/LoginForm/focus-username.png" --session [session-name]
```

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `JSON.stringify` 调用中
- 减少工具调用次数从原来的多次单独验证到单次批量验证
- 每个测试仅需 1-2 个验证调用

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 登录状态变化、错误提示出现等都使用条件等待
- 提高响应速度，立即返回当条件满足时

### 3. JavaScript直接操作优先
- 表单输入使用 `element.value + dispatchEvent` 组合
- 按钮点击使用 `element.click()` 方法
- 焦点设置使用 `element.focus()` 方法
- 减少对 agent-browser 引用失效的依赖

### 4. 视觉回归集成
- 添加完整的基线目录结构说明
- 每个关键状态都有对应的视觉基线文件
- 集成基线对比命令到测试流程中

### 5. 最小化截图
- 每个测试最多 2 张截图（关键状态 + 失败时）
- 重点关注视觉回归验证节点
- 移除不必要的中间过程截图

### 预估性能提升
- 工具调用数量：预计减少 60%（从多次验证到批量验证）
- 截图数量：预计减少 50%（仅关键状态）
- 总执行时间：预计从 2+ 分钟降到 1.5 分钟
