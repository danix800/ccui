# QuickSettingsPanel 组件测试脚本

## 组件概述
快速设置面板组件，从页面右侧滑出显示，提供常用设置项的快速访问。包含主题切换、语言选择、通知设置、显示选项等功能。面板有半透明背景遮罩，支持多种关闭方式（点击遮罩、关闭按钮、ESC 键）。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：设置面板测试需要保持登录状态，多个测试之间共享设置状态，复用会话更高效。

---

# 测试 1：打开快速设置面板

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 找到设置图标按钮（通常在右上角）
4. 点击设置图标

## 预期结果
- 设置面板从右侧滑出
- 面板背景有半透明遮罩
- 面板显示设置选项
- 面板有流畅的滑入动画

## 验证方式
```javascript
// 检查设置面板是否打开
const settingsPanel = document.querySelector('[class*="QuickSettings"]') ||
                      document.querySelector('[class*="settings-panel"]') ||
                      document.querySelector('aside[class*="fixed"]');
const overlay = document.querySelector('[class*="bg-black"][class*="bg-opacity"]');
settingsPanel !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 设置按钮 | `button[aria-label*="settings" i], button svg[class*="settings"]` | 包含 Settings 图标的按钮 |
| 设置面板 | `[class*="QuickSettings"], aside.fixed` | 右侧固定定位的面板 |
| 遮罩层 | `.fixed.bg-black.bg-opacity-50` | 半透明背景 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击设置按钮 | `agent-browser click @ref` | `document.querySelector('button svg[class*="settings"]')?.closest('button').click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
保持面板打开

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`QuickSettingsPanel-1-[步骤]-[时间戳].png`

## 备注
- 设置按钮通常在顶部工具栏右侧
- 面板可能使用 Framer Motion 动画

---

# 测试 2：主题切换功能

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 快速设置面板已打开
- 依赖「测试 1」执行完成

## 测试步骤
1. 在设置面板中找到"主题"设置
2. 记录当前主题状态
3. 点击主题切换按钮/开关
4. 观察界面主题变化

## 预期结果
- 主题从浅色切换为深色（或反向）
- 整个界面颜色同步更新
- 主题设置保存到 localStorage

## 验证方式
```javascript
// 检查主题是否切换
const isDark = document.documentElement.classList.contains('dark') ||
               document.body.classList.contains('dark');
const savedTheme = localStorage.getItem('theme') || localStorage.getItem('color-theme');
// 根据初始状态判断是否切换成功
true // 需要在执行时动态判断
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 主题开关 | `[role="switch"], input[type="checkbox"]` | 切换按钮元素 |
| 主题标签 | `label:contains("主题"), label:contains("Theme")` | 设置项标签 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击主题开关 | `agent-browser click @ref` | `document.querySelector('[role="switch"]').click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
再次点击主题开关恢复原始主题

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`QuickSettingsPanel-2-[步骤]-[时间戳].png`

## 备注
- DarkModeToggle 组件负责主题切换
- 主题状态存储在 localStorage

---

# 测试 3：通知设置开关

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 快速设置面板已打开
- 依赖「测试 2」执行完成

## 测试步骤
1. 在设置面板中找到"通知"设置
2. 点击通知开关
3. 观察设置状态变化

## 预期结果
- 通知开关状态切换
- 如果开启通知，可能触发浏览器通知权限请求
- 设置状态保存

## 验证方式
```javascript
// 检查通知设置状态
const notificationSwitch = document.querySelector('[aria-label*="notification" i] input, label:contains("通知") + * [role="switch"]');
const savedNotification = localStorage.getItem('notifications') || localStorage.getItem('enableNotifications');
notificationSwitch !== null || savedNotification !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 通知开关 | `[aria-label*="notification" i] [role="switch"], input[name*="notification"]` | 通知设置的开关 |
| 通知标签 | `label:contains("通知"), label:contains("Notification")` | 设置项标签 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击通知开关 | `agent-browser click @ref` | 找到通知相关开关并点击 | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
恢复通知设置原始状态

## 预估时间
20秒

## 截图要求
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`QuickSettingsPanel-3-[步骤]-[时间戳].png`

## 备注
- 通知功能可能需要浏览器权限
- 设置可能存储在 localStorage 或后端

---

# 测试 4：使用 ESC 键关闭面板

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 快速设置面板已打开
- 依赖「测试 3」执行完成

## 测试步骤
1. 确保设置面板处于打开状态
2. 按下 ESC 键
3. 观察面板关闭

## 预期结果
- 面板滑出关闭
- 遮罩层消失
- 之前的设置已保存

## 验证方式
```javascript
// 检查面板是否关闭
const settingsPanel = document.querySelector('[class*="QuickSettings"], aside.fixed');
const overlay = document.querySelector('.fixed.bg-black.bg-opacity-50');
settingsPanel === null || settingsPanel.classList.contains('hidden')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 设置面板 | `[class*="QuickSettings"], aside.fixed` | 应变为 null 或 hidden |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 按 ESC | `agent-browser press "Escape"` | `document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
无需清理

## 预估时间
15秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`QuickSettingsPanel-4-[步骤]-[时间戳].png`

## 备注
- ESC 键是常见的关闭快捷键
- 面板可能有关闭动画

---

# 测试 5：点击遮罩关闭面板

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 4」执行完成

## 测试步骤
1. 重新打开设置面板
2. 点击面板外的遮罩区域
3. 观察面板关闭

## 预期结果
- 点击遮罩后面板关闭
- 遮罩层消失
- 关闭动画流畅

## 验证方式
```javascript
// 检查面板是否关闭
const settingsPanel = document.querySelector('[class*="QuickSettings"], aside.fixed');
settingsPanel === null || settingsPanel.classList.contains('hidden') ||
getComputedStyle(settingsPanel).display === 'none'
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 设置按钮 | `button svg[class*="settings"]` | 包含 Settings 图标的按钮 |
| 遮罩层 | `.fixed.bg-black.bg-opacity-50, [class*="overlay"]` | 半透明背景 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 打开设置面板 | `agent-browser click @ref` | 点击设置按钮 | 2 |
| 点击遮罩 | `agent-browser click @ref` | `document.querySelector('.fixed.bg-black.bg-opacity-50').click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
面板已关闭，无需清理

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`QuickSettingsPanel-5-[步骤]-[时间戳].png`

## 备注
- 点击遮罩关闭是常见的 UX 模式
- 遮罩层应有 onClick 事件处理
