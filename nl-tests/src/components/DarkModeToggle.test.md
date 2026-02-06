# DarkModeToggle 组件测试脚本

## 组件概述
深色模式切换组件，提供一个滑动开关按钮来切换应用的明暗主题。组件使用 ThemeContext 管理主题状态，支持 localStorage 持久化。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间有状态依赖（如测试2依赖测试1切换后的深色模式状态），选择串行执行。

---

# 测试 1：按钮可访问性

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 找到深色模式切换按钮
4. 检查按钮的 ARIA 属性

## 预期结果
- 按钮具有 role="switch" 属性
- 按钮具有 aria-checked 属性
- 按钮具有 aria-label="Toggle dark mode" 属性

## 验证方式
```javascript
const btn = document.querySelector('[role="switch"][aria-label="Toggle dark mode"]');
btn !== null &&
btn.getAttribute('role') === 'switch' &&
btn.hasAttribute('aria-checked') &&
btn.getAttribute('aria-label') === 'Toggle dark mode'
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 定位按钮 | `agent-browser snapshot` 找 @ref | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]')` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
无需清理

## 预估时间
30秒

## 备注
- 确保组件符合 WCAG 可访问性标准

---

# 测试 2：从浅色模式切换到深色模式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 当前处于浅色模式（默认状态或通过重置确认）
- 依赖「测试 1」已执行

## 测试步骤
1. 确认当前 aria-checked 属性为 "false"（浅色模式）
2. 截图保存浅色模式下的页面状态
3. 点击深色模式切换按钮
4. 等待 300ms 让动画完成

## 预期结果
- 按钮的 aria-checked 属性变为 "true"
- 整个页面的配色方案切换为深色主题
- 页面背景变暗，文字变为浅色

## 验证方式
```javascript
// 检查按钮状态
document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').getAttribute('aria-checked') === 'true'

// 检查页面主题
document.documentElement.classList.contains('dark')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |
| 滑块 | `.bg-white.rounded-full.shadow-lg` | 按钮内的第一个 span |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
无需清理（测试 3 会切换回来）

## 预估时间
30秒

## 备注
- 切换动画持续时间为 200ms
- 如果直接点击失败，使用 JS 方式

---

# 测试 3：从深色模式切换到浅色模式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 2」已执行（当前处于深色模式）

## 测试步骤
1. 确认当前 aria-checked 属性为 "true"（深色模式）
2. 截图保存深色模式下的页面状态
3. 点击深色模式切换按钮
4. 等待 300ms 让动画完成

## 预期结果
- 按钮的 aria-checked 属性变为 "false"
- 整个页面的配色方案切换为浅色主题
- 页面背景变亮，文字变为深色

## 验证方式
```javascript
// 检查按钮状态
document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').getAttribute('aria-checked') === 'false'

// 检查页面主题
!document.documentElement.classList.contains('dark')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理

## 预估时间
30秒

## 备注
- 这是双向切换测试的第二部分

---

# 测试 4：多次连续切换

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 3」已执行

## 测试步骤
1. 找到深色模式切换按钮
2. 记录当前状态（aria-checked 值）
3. 连续点击切换按钮 4 次
4. 每次点击后等待 300ms 让动画完成

## 预期结果
- 每次点击都正确切换主题
- 最终状态与初始状态一致（偶数次点击）
- 按钮状态和页面主题保持同步

## 验证方式
```javascript
// 记录初始状态
const initialState = document.querySelector('[role="switch"]').getAttribute('aria-checked');
// 点击 4 次后应该回到初始状态
document.querySelector('[role="switch"]').getAttribute('aria-checked') === initialState
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
无需清理

## 预估时间
1分钟

## 备注
- 测试组件在连续操作下的稳定性
- 每次点击间隔 300ms 以确保动画完成

---

# 测试 5：主题状态持久化

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 4」已执行

## 测试步骤
1. 记录当前主题状态
2. 如果当前是浅色模式，切换到深色模式
3. 验证 localStorage 中的值
4. 刷新页面
5. 等待页面重新加载完成（可能需要重新登录）
6. 检查主题状态是否保持

## 预期结果
- 刷新后主题状态保持不变
- 切换按钮的 aria-checked 属性与刷新前一致
- localStorage 中有正确的主题值

## 验证方式
```javascript
// 刷新前记录状态
const stateBeforeRefresh = document.querySelector('[role="switch"]').getAttribute('aria-checked');
// 刷新后检查
// document.querySelector('[role="switch"]').getAttribute('aria-checked') === stateBeforeRefresh

// 也可以检查 localStorage
localStorage.getItem('theme') // 应该是 'dark' 或 'light'
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` |
| 检查 localStorage | `agent-browser exec 'localStorage.getItem("theme")'` | N/A |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
切换回浅色模式以便下次测试从干净状态开始：
```javascript
if (document.documentElement.classList.contains('dark')) {
  document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click();
}
```

## 预估时间
1分钟

## 备注
- 主题状态保存在 localStorage
- ThemeContext 在初始化时读取保存的状态
- 刷新页面后可能需要重新登录
