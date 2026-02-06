# DarkModeToggle 组件测试脚本

## 组件概述
深色模式切换组件，提供一个滑动开关按钮来切换应用的明暗主题。组件使用 ThemeContext 管理主题状态，支持 localStorage 持久化。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间有状态依赖（如测试2依赖测试1切换后的深色模式状态），选择串行执行。

---

# 测试 1：按钮可访问性

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式切换按钮可访问性
  As a 用户（包括使用辅助技术的用户）
  I want to 通过辅助技术识别和使用深色模式切换按钮
  So that 所有用户都能无障碍地切换主题

Scenario: 验证按钮符合 WCAG 可访问性标准
  Given 用户已登录并进入主界面
  When 检查深色模式切换按钮的属性
  Then 按钮应具有正确的 ARIA 属性
  And 按钮应被辅助技术正确识别
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `${test_username}`，密码: `${test_password}`）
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
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| 切换按钮 | 顶部导航栏右侧的深色模式切换按钮，是一个带滑块的开关样式按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` | 无 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 定位按钮 | `agent-browser snapshot` 找 @ref | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]')` | 2 | 500ms |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
无需清理

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态）
- [x] 验证按钮属性后截图（确认按钮存在）

## 视觉回归测试
### 基线对比节点
- 初始页面状态（包含深色模式切换按钮的导航栏）

### 对比命令
```bash
# 截图保存基线
agent-browser screenshot --session [session-name] --output "nl-tests/baselines/DarkModeToggle/accessibility-baseline.png"
```

## 备注
- 确保组件符合 WCAG 可访问性标准

---

# 测试 2：从浅色模式切换到深色模式

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式切换功能
  As a 用户
  I want to 点击切换按钮从浅色模式切换到深色模式
  So that 能够在不同光线条件下获得更好的视觉体验

Scenario: 浅色切换到深色模式
  Given 当前处于浅色模式（默认状态）
  When 点击深色模式切换按钮
  Then 页面应切换到深色主题
  And 按钮状态应更新为深色模式激活状态
  And 主题变化应有平滑过渡动画
```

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
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| 切换按钮 | 顶部导航栏右侧的深色模式切换按钮，圆形开关样式 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` | 无 |
| 滑块 | 按钮内部的白色圆形滑块元素 | `.bg-white.rounded-full.shadow-lg` | 按钮内的第一个 span | 无 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` | 2 | 300ms |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
无需清理（测试 3 会切换回来）

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（浅色模式状态）
- [x] 点击按钮后截图（深色模式状态）
- [ ] 失败时截图（调试用）

## 视觉回归测试
### 基线对比节点
- 浅色模式初始状态
- 深色模式切换后状态

### 对比命令
```bash
# 浅色模式基线
agent-browser screenshot --session [session-name] --output "nl-tests/baselines/DarkModeToggle/light-mode-baseline.png"

# 切换后深色模式对比
agent-browser screenshot --session [session-name] --output "current-dark-mode.png"
node nl-tests/tools/visual-diff.js \
  --baseline "nl-tests/baselines/DarkModeToggle/dark-mode-baseline.png" \
  --current "current-dark-mode.png" \
  --threshold 0.05 \
  --output "nl-tests/reports/light-to-dark-diff.png"
```

## 备注
- 切换动画持续时间为 200ms
- 如果直接点击失败，使用 JS 方式

---

# 测试 3：从深色模式切换到浅色模式

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式切换功能（反向切换）
  As a 用户
  I want to 点击切换按钮从深色模式切换回浅色模式
  So that 能够根据需要恢复浅色主题

Scenario: 深色切换到浅色模式
  Given 当前处于深色模式状态
  When 再次点击深色模式切换按钮
  Then 页面应切换回浅色主题
  And 按钮状态应更新为浅色模式状态
  And 主题切换应保持一致的用户体验
```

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
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| 切换按钮 | 顶部导航栏右侧的深色模式切换按钮，当前处于激活状态 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked="true"]` | 无 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` | 2 | 300ms |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（深色模式状态）
- [x] 切换后截图（回到浅色模式）
- [ ] 失败时截图（调试用）

## 视觉回归测试
### 基线对比节点
- 切换回浅色模式后的最终状态（应与测试1的初始状态基本一致）

### 对比命令
```bash
# 与测试1的浅色模式基线对比
agent-browser screenshot --session [session-name] --output "current-light-restored.png"
node nl-tests/tools/visual-diff.js \
  --baseline "nl-tests/baselines/DarkModeToggle/light-mode-baseline.png" \
  --current "current-light-restored.png" \
  --threshold 0.02 \
  --output "nl-tests/reports/dark-to-light-diff.png"
```

## 备注
- 这是双向切换测试的第二部分

---

# 测试 4：多次连续切换

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式切换稳定性
  As a 用户
  I want to 多次连续切换深色模式
  So that 确保功能在频繁使用下保持稳定

Scenario: 连续多次切换操作
  Given 当前处于任意主题模式
  When 连续点击切换按钮4次
  Then 每次点击都应正确响应
  And 最终状态应与初始状态一致
  And 不应出现状态不同步问题
```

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
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| 切换按钮 | 深色模式切换开关，需要连续点击测试 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` | 无 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` | 2 | 300ms |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
无需清理

## 预估时间
1分钟

## 截图要求
- [x] 测试开始前截图（初始状态）
- [ ] 每次切换后截图（可选，用于调试）
- [x] 测试结束后截图（最终状态）

## 视觉回归测试
### 基线对比节点
- 连续切换后的最终状态（应与初始状态一致）

### 对比命令
```bash
# 与初始状态对比
agent-browser screenshot --session [session-name] --output "current-after-multiple-toggles.png"
node nl-tests/tools/visual-diff.js \
  --baseline "nl-tests/baselines/DarkModeToggle/accessibility-baseline.png" \
  --current "current-after-multiple-toggles.png" \
  --threshold 0.02 \
  --output "nl-tests/reports/multiple-toggle-stability-diff.png"
```

## 备注
- 测试组件在连续操作下的稳定性
- 每次点击间隔 300ms 以确保动画完成

---

# 测试 5：主题状态持久化

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式状态持久化
  As a 用户
  I want to 刷新页面后保持选定的主题模式
  So that 不需要重复设置偏好的主题

Scenario: 主题状态跨会话保持
  Given 当前设置为深色模式
  When 刷新页面并重新登录
  Then 页面应保持深色主题状态
  And localStorage 中应存储正确的主题值
  And 切换按钮状态应与保存的主题一致
```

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
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 | data-testid（推荐） |
|---------|----------|-----------|---------|-------------------|
| 切换按钮 | 页面刷新后的深色模式切换按钮 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` | 无 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 | 等待时间 |
|------|----------|---------------|----------|----------|
| 点击切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` | 2 | 300ms |
| 检查 localStorage | `agent-browser exec 'localStorage.getItem("theme")'` | N/A | 1 | 0ms |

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

## 截图要求
- [x] 刷新前深色模式状态截图
- [x] 刷新后保持状态截图
- [ ] localStorage 验证截图（可选）

## 视觉回归测试
### 基线对比节点
- 刷新前后的深色模式状态应保持一致

### 对比命令
```bash
# 刷新前状态
agent-browser screenshot --session [session-name] --output "before-refresh-state.png"
# 页面刷新并重新登录
# 刷新后状态
agent-browser screenshot --session [session-name] --output "after-refresh-state.png"
node nl-tests/tools/visual-diff.js \
  --baseline "before-refresh-state.png" \
  --current "after-refresh-state.png" \
  --threshold 0.03 \
  --output "nl-tests/reports/persistence-test-diff.png"
```

## 备注
- 主题状态保存在 localStorage
- ThemeContext 在初始化时读取保存的状态
- 刷新页面后可能需要重新登录