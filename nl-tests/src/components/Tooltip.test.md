# Tooltip 组件测试脚本

## 组件概述
Tooltip 是一个工具提示组件，当用户将鼠标悬停在目标元素上时显示提示内容。支持四个方向定位（top/bottom/left/right），可配置显示延迟时间（默认 500ms）。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间无状态依赖，但为节省登录时间，选择串行执行复用会话。

---

# 测试 1：Tooltip 基本显示功能

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 页面中存在带有 Tooltip 的元素（如侧边栏的刷新按钮）

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 找到侧边栏中带有 Tooltip 的刷新按钮（Refresh 按钮）
4. 将鼠标悬停在该按钮上
5. 等待 600ms（超过默认 500ms 延迟）
6. 观察 Tooltip 是否显示

## 预期结果
- Tooltip 在悬停约 500ms 后出现
- Tooltip 内容正确显示（如 "Refresh projects and sessions"）
- Tooltip 有淡入动画效果

## 验证方式
```javascript
// 检查 Tooltip 元素是否存在且可见
const tooltip = document.querySelector('.absolute.z-50.px-2.py-1.text-xs');
tooltip !== null && tooltip.textContent.length > 0
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Tooltip 内容 | `.absolute.z-50.px-2.py-1.text-xs` | `[class*="animate-in"]` |
| 刷新按钮 | `button[aria-label*="Refresh"]` | 侧边栏顶部的刷新图标按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 悬停在按钮上 | `agent-browser hover @ref` | `agent-browser exec 'document.querySelector("button[aria-label*=\"Refresh\"]").dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}))'` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
将鼠标移出按钮区域

## 预估时间
30秒

## 备注
- Tooltip 使用 500ms 延迟显示，测试时需等待足够时间
- 组件使用 `pointer-events-none` 防止 Tooltip 本身响应鼠标事件

---

# 测试 2：Tooltip 隐藏功能

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 1」已执行（Tooltip 已显示）

## 测试步骤
1. 在 Tooltip 显示状态下，将鼠标移出目标元素
2. 观察 Tooltip 是否立即隐藏

## 预期结果
- 鼠标移出后 Tooltip 立即消失
- 无残留视觉元素

## 验证方式
```javascript
// 检查 Tooltip 元素是否已从 DOM 移除
document.querySelector('.absolute.z-50.px-2.py-1.text-xs') === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Tooltip 内容 | `.absolute.z-50.px-2.py-1.text-xs` | 应为 null |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 移出按钮 | `agent-browser hover @ref` (移到其他元素) | `agent-browser exec 'document.querySelector("button[aria-label*=\"Refresh\"]").dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}))'` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
无需清理

## 预估时间
15秒

## 备注
- 移出时会清除 setTimeout 计时器，防止延迟显示

---

# 测试 3：Tooltip 位置 - 顶部（默认）

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 2」已执行

## 测试步骤
1. 找到页面中使用默认位置（top）的 Tooltip 元素
2. 悬停并等待 Tooltip 显示
3. 检查 Tooltip 相对于目标元素的位置

## 预期结果
- Tooltip 出现在目标元素的上方
- Tooltip 水平居中对齐

## 验证方式
```javascript
// 检查 Tooltip 是否包含顶部定位的类
const tooltip = document.querySelector('.absolute.z-50');
tooltip && tooltip.classList.contains('bottom-full') && tooltip.classList.contains('mb-2')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 顶部定位 Tooltip | `.absolute.z-50.bottom-full.mb-2` | 包含 `-translate-x-1/2` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 悬停触发 | `agent-browser hover @ref` | JS dispatchEvent mouseenter |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
移出鼠标

## 预估时间
30秒

## 备注
- `bottom-full` 表示 Tooltip 底边对齐目标顶边
- `mb-2` 提供 8px 间距

---

# 测试 4：鼠标快速移入移出不显示 Tooltip

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 3」已执行

## 测试步骤
1. 找到带有 Tooltip 的元素
2. 快速移入并在 300ms 内移出（小于 500ms 延迟）
3. 等待 200ms
4. 观察是否有 Tooltip 显示

## 预期结果
- 由于移出时清除了计时器，Tooltip 不会显示
- 无闪烁或部分显示

## 验证方式
```javascript
// 快速移入移出后，Tooltip 不应存在
document.querySelector('.absolute.z-50.px-2.py-1.text-xs') === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Tooltip 内容 | `.absolute.z-50.px-2.py-1.text-xs` | 应为 null |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 快速移入 | `agent-browser hover @ref` | JS dispatchEvent mouseenter |
| 快速移出 | `agent-browser hover @other-ref` | JS dispatchEvent mouseleave |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
无需清理

## 预估时间
20秒

## 备注
- 测试延迟机制的正确性
- 验证 clearTimeout 逻辑

---

# 测试 5：深色模式下的 Tooltip 样式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 4」已执行

## 测试步骤
1. 确保应用处于深色模式（检查 `documentElement.classList.contains('dark')`）
2. 如果不是深色模式，点击深色模式切换按钮
3. 找到带有 Tooltip 的元素并悬停
4. 等待 600ms 让 Tooltip 显示
5. 截图检查 Tooltip 的颜色样式

## 预期结果
- Tooltip 背景为浅色（bg-gray-100）
- Tooltip 文字为深色（text-gray-900）

## 验证方式
```javascript
// 检查深色模式下的样式
const tooltip = document.querySelector('.absolute.z-50');
const isDarkMode = document.documentElement.classList.contains('dark');
isDarkMode && tooltip !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| Tooltip 内容 | `.absolute.z-50` | `[class*="dark:text-gray-900"]` |
| 深色模式切换 | `[role="switch"][aria-label="Toggle dark mode"]` | `button[aria-checked]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击深色模式切换 | `agent-browser click @ref` | `document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click()` |
| 悬停触发 Tooltip | `agent-browser hover @ref` | JS dispatchEvent mouseenter |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
切换回浅色模式：
```javascript
if (document.documentElement.classList.contains('dark')) {
  document.querySelector('[role="switch"][aria-label="Toggle dark mode"]').click();
}
```

## 预估时间
45秒

## 备注
- 组件使用 Tailwind 的 dark: 前缀处理深色模式样式
- 深色模式下背景和文字颜色反转
- 如果深色模式切换按钮点击失败，使用 JS 方式
