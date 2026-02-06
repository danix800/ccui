# LoginForm 组件测试脚本

## 组件概述
登录表单组件，提供用户名和密码输入进行认证。组件使用 AuthContext 管理认证状态，支持表单验证、加载状态和错误提示。

## 执行模式
- [ ] 串行执行（测试间可复用浏览器会话和登录状态）
- [x] 独立执行（每个测试需独立的浏览器会话）

选择依据：每个测试需要从未登录状态开始，无法复用登录后的会话。

---

# 测试 1：登录表单显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 观察登录表单界面

## 预期结果
- 显示 Logo 图标（MessageSquare 图标）
- 显示标题 "Claude Code UI" 或本地化标题
- 显示用户名输入框，带有 placeholder
- 显示密码输入框，带有 placeholder
- 显示登录按钮
- 表单居中显示在页面

## 验证方式
```javascript
// 检查登录表单元素是否存在
const usernameInput = document.querySelector('input#username');
const passwordInput = document.querySelector('input#password');
const submitButton = document.querySelector('button[type="submit"]');
usernameInput !== null && passwordInput !== null && submitButton !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 用户名输入框 | `input#username` | `input[placeholder*="username" i]` |
| 密码输入框 | `input#password` | `input[type="password"]` |
| 登录按钮 | `button[type="submit"]` | `button.bg-blue-600` |
| 登录卡片 | `.bg-card.rounded-lg` | `form` 的父元素 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 无交互 | N/A | N/A |

## 资源依赖
- [ ] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
无需清理

## 预估时间
15秒

## 备注
- 登录表单在用户未认证时自动显示

---

# 测试 2：成功登录流程

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态
- 测试账户已存在

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 在用户名输入框输入 `test`
3. 在密码输入框输入 `test1234`
4. 点击登录按钮
5. 等待登录完成（最多 5 秒）

## 预期结果
- 点击登录后按钮显示加载状态
- 登录成功后跳转到主界面
- 主界面显示侧边栏和项目列表

## 验证方式
```javascript
// 检查是否已进入主界面（存在侧边栏）
const sidebar = document.querySelector('[class*="sidebar"]') || document.querySelector('aside');
const loginForm = document.querySelector('input#username');
sidebar !== null && loginForm === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 用户名输入框 | `input#username` | `input[placeholder*="username" i]` |
| 密码输入框 | `input#password` | `input[type="password"]` |
| 登录按钮 | `button[type="submit"]` | `button.bg-blue-600` |
| 侧边栏 | `aside` | `[class*="sidebar"]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 输入用户名 | `agent-browser type @ref "test"` | `document.querySelector('input#username').value = 'test'; document.querySelector('input#username').dispatchEvent(new Event('input', {bubbles: true}))` |
| 输入密码 | `agent-browser type @ref "test1234"` | `document.querySelector('input#password').value = 'test1234'; document.querySelector('input#password').dispatchEvent(new Event('input', {bubbles: true}))` |
| 点击登录 | `agent-browser click @ref` | `document.querySelector('button[type="submit"]').click()` |

## 资源依赖
- [ ] 需要登录
- [x] 需要特定数据（测试账户 test/test1234）
- [ ] 依赖前置测试

## 清理步骤
测试结束后关闭浏览器会话

## 预估时间
30秒

## 备注
- 测试账户: test / test1234
- 登录成功后会设置 localStorage 中的 auth-token

---

# 测试 3：空字段验证

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 不输入任何内容，直接点击登录按钮
3. 观察错误提示

## 预期结果
- 显示错误提示信息（"请填写所有必填字段" 或类似）
- 表单不提交
- 登录按钮保持可点击状态

## 验证方式
```javascript
// 检查错误提示是否显示
const errorDiv = document.querySelector('.bg-red-100, [class*="bg-red"]');
errorDiv !== null && errorDiv.textContent.length > 0
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 登录按钮 | `button[type="submit"]` | `button.bg-blue-600` |
| 错误提示 | `.bg-red-100` | `[class*="bg-red"], p.text-red-700` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击登录 | `agent-browser click @ref` | `document.querySelector('button[type="submit"]').click()` |

## 资源依赖
- [ ] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
关闭浏览器会话

## 预估时间
20秒

## 备注
- 测试客户端表单验证
- 错误信息可能已本地化

---

# 测试 4：错误密码处理

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 在用户名输入框输入 `test`
3. 在密码输入框输入 `wrongpassword`
4. 点击登录按钮
5. 等待服务器响应（最多 5 秒）
6. 观察错误提示

## 预期结果
- 显示加载状态
- 登录失败后显示错误提示
- 表单保持在页面上，可以重新输入

## 验证方式
```javascript
// 检查错误提示是否显示
const errorDiv = document.querySelector('.bg-red-100, [class*="bg-red"]');
const loginForm = document.querySelector('input#username');
errorDiv !== null && loginForm !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 用户名输入框 | `input#username` | `input[placeholder*="username" i]` |
| 密码输入框 | `input#password` | `input[type="password"]` |
| 登录按钮 | `button[type="submit"]` | `button.bg-blue-600` |
| 错误提示 | `.bg-red-100` | `[class*="bg-red"], p.text-red-700` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 输入用户名 | `agent-browser type @ref "test"` | JS value + dispatchEvent |
| 输入密码 | `agent-browser type @ref "wrongpassword"` | JS value + dispatchEvent |
| 点击登录 | `agent-browser click @ref` | `document.querySelector('button[type="submit"]').click()` |

## 资源依赖
- [ ] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
关闭浏览器会话

## 预估时间
30秒

## 备注
- 测试服务器端验证和错误处理
- 错误信息不应泄露账户是否存在

---

# 测试 5：输入框焦点样式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户处于未登录状态

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 点击用户名输入框使其获得焦点
3. 截图保存当前状态
4. 检查焦点样式

## 预期结果
- 获得焦点的输入框显示蓝色边框环
- 视觉上明显可见焦点状态

## 验证方式
```javascript
// 检查输入框是否获得焦点
document.activeElement === document.querySelector('input#username')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 用户名输入框 | `input#username` | `input[placeholder*="username" i]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击输入框 | `agent-browser click @ref` | `document.querySelector('input#username').focus()` |

## 资源依赖
- [ ] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
关闭浏览器会话

## 预估时间
15秒

## 备注
- 焦点样式是可访问性的重要部分
- 使用 focus:ring-2 focus:ring-blue-500 样式
