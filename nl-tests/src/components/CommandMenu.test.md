# CommandMenu 组件测试脚本

## 组件概述
命令菜单组件，提供斜杠命令的自动补全功能。当用户在输入框中输入 `/` 时触发显示，支持键盘导航（上/下箭头、回车选择、ESC关闭）和命令过滤。命令列表来自后端 API，显示命令名称和描述。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试需要先登录并进入会话界面，复用登录状态可提高效率。

---

# 测试 1：输入 / 触发命令菜单显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 已选择一个项目和会话

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 等待主界面加载完成
4. 找到消息输入框
5. 在输入框中输入 `/`

## 预期结果
- 输入 `/` 后命令菜单弹出
- 菜单显示在输入框上方或下方
- 菜单包含可用命令列表
- 每个命令显示名称和描述

## 验证方式
```javascript
// 检查命令菜单是否显示
const commandMenu = document.querySelector('[class*="CommandMenu"]') ||
                    document.querySelector('.absolute.bottom-full, .absolute.top-full');
const commandItems = document.querySelectorAll('[class*="command"], [role="option"]');
commandMenu !== null && commandItems.length > 0
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 消息输入框 | `textarea[placeholder*="Type / for commands, @ for files, or ask Claude anything" i]` | `.message-input textarea` |
| 命令菜单 | `.absolute.bottom-full, .absolute.top-full` | `[class*="CommandMenu"]` |
| 命令项 | `[class*="px-3"][class*="py-2"]` | `[role="option"]` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击输入框 | `agent-browser click @ref` | `document.querySelector('textarea').focus()` | 2 |
| 输入 / | `agent-browser type @ref "/"` | `textarea.value = "/"; textarea.dispatchEvent(new Event('input', {bubbles: true}))` | 2 |

## 资源依赖
- [x] 需要登录
- [x] 需要特定数据（有可用会话）
- [ ] 依赖前置测试

## 清理步骤
按 ESC 关闭命令菜单

## 预估时间
45秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`CommandMenu-1-[步骤]-[时间戳].png`

## 备注
- 命令数据从 `/api/commands` 获取
- 菜单使用绝对定位显示在输入框附近

---

# 测试 2：使用键盘导航命令菜单

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 命令菜单已打开
- 依赖「测试 1」执行完成

## 测试步骤
1. 确认命令菜单已打开且有命令列表
2. 按下键盘向下箭头键
3. 观察选中项变化
4. 按下键盘向上箭头键
5. 观察选中项变化

## 预期结果
- 按向下箭头：选中下一个命令项（高亮显示）
- 按向上箭头：选中上一个命令项
- 选中项有视觉区分（背景色或边框变化）

## 验证方式
```javascript
// 检查是否有选中项
const selectedItem = document.querySelector('[class*="bg-gray-100"], [class*="bg-accent"]');
selectedItem !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 选中的命令项 | `[class*="bg-gray-100"], [class*="bg-accent"]` | 高亮背景的项 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 按向下箭头 | `agent-browser press "ArrowDown"` | `document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}))` | 2 |
| 按向上箭头 | `agent-browser press "ArrowUp"` | `document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowUp', bubbles: true}))` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
无需清理，保持菜单打开

## 预估时间
20秒

## 截图要求
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`CommandMenu-2-[步骤]-[时间戳].png`

## 备注
- selectedIndex 状态控制当前选中项
- 索引循环：到达末尾会回到开头

---

# 测试 3：使用 ESC 关闭命令菜单

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 命令菜单已打开
- 依赖「测试 2」执行完成

## 测试步骤
1. 确认命令菜单已打开
2. 按下 ESC 键

## 预期结果
- 命令菜单关闭
- 输入框内容清空（/ 被移除）
- 焦点保持在输入框

## 验证方式
```javascript
// 检查命令菜单是否关闭
const commandMenu = document.querySelector('[class*="CommandMenu"]') ||
                    document.querySelector('.absolute.bottom-full, .absolute.top-full');
const textarea = document.querySelector('textarea');
commandMenu === null && textarea.value === ''
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 命令菜单 | `.absolute.bottom-full, .absolute.top-full` | 应为 null |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 按 ESC | `agent-browser press "Escape"` | `document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理

## 预估时间
15秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`CommandMenu-3-[步骤]-[时间戳].png`

## 备注
- ESC 会触发 onClose 回调
- 同时清空输入内容

---

# 测试 4：选择命令并插入

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 3」执行完成

## 测试步骤
1. 在输入框中重新输入 `/`
2. 等待命令菜单显示
3. 使用向下箭头选择一个命令
4. 按回车键选择该命令

## 预期结果
- 按回车后命令被插入到输入框
- 命令菜单关闭
- 输入框显示完整的命令名称

## 验证方式
```javascript
// 检查命令是否被插入
const textarea = document.querySelector('textarea');
const commandMenu = document.querySelector('.absolute.bottom-full, .absolute.top-full');
textarea.value.startsWith('/') && textarea.value.length > 1 && commandMenu === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 消息输入框 | `textarea[placeholder*="Type / for commands, @ for files, or ask Claude anything" i]` | `.message-input textarea` |
| 命令菜单 | `.absolute.bottom-full, .absolute.top-full` | 应为 null |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 输入 / | `agent-browser type @ref "/"` | JS dispatchEvent | 2 |
| 按向下箭头 | `agent-browser press "ArrowDown"` | JS KeyboardEvent | 2 |
| 按回车 | `agent-browser press "Enter"` | JS KeyboardEvent | 2 |

## 资源依赖
- [x] 需要登录
- [x] 需要特定数据（有可用命令）
- [x] 依赖前置测试（测试 3）

## 清理步骤
清空输入框内容

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`CommandMenu-4-[步骤]-[时间戳].png`

## 备注
- onSelect 回调传入完整命令名（带 /）
- 选择后输入框会自动聚焦

---

# 测试 5：命令过滤功能

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 4」执行完成

## 测试步骤
1. 清空输入框
2. 输入 `/h`（假设有以 h 开头的命令如 /help）
3. 观察命令列表过滤结果

## 预期结果
- 只显示以 `/h` 开头或包含 `h` 的命令
- 其他不匹配的命令被过滤掉
- 如果没有匹配命令，菜单可能关闭或显示空状态

## 验证方式
```javascript
// 检查命令过滤是否生效
const commandItems = document.querySelectorAll('[class*="px-3"][class*="py-2"]');
const visibleCommands = Array.from(commandItems).filter(item =>
  item.textContent.toLowerCase().includes('h')
);
// 过滤后命令数量应该减少或所有可见命令都包含 h
commandItems.length === 0 || visibleCommands.length === commandItems.length
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 消息输入框 | `textarea[placeholder*="Type / for commands, @ for files, or ask Claude anything" i]` | `.message-input textarea` |
| 命令项 | `[class*="px-3"][class*="py-2"]` | 命令菜单内的列表项 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 清空输入框 | `agent-browser clear @ref` | `textarea.value = ''` | 2 |
| 输入 /h | `agent-browser type @ref "/h"` | JS dispatchEvent | 2 |

## 资源依赖
- [x] 需要登录
- [x] 需要特定数据（有多个命令可供过滤）
- [x] 依赖前置测试（测试 4）

## 清理步骤
关闭命令菜单，清空输入框

## 预估时间
25秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`CommandMenu-5-[步骤]-[时间戳].png`

## 备注
- 过滤使用 commands.filter 实现
- 匹配逻辑：命令名包含输入的搜索词（去掉 / 后）
