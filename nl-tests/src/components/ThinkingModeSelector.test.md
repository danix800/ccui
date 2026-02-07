# ThinkingModeSelector 组件测试脚本

## 组件概述
思维模式选择器组件，允许用户为 Claude 选择不同的扩展思考模式。支持 5 种模式：无扩展思考(none)、思考(think)、深度思考(think-hard)、更深度思考(think-harder)、超级思考(ultrathink)。每种模式有不同的 token 预算，影响 AI 的思考深度。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：模式切换测试需要保持登录状态和会话上下文，复用会话更高效。

---

# 测试 1：思维模式选择器显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 已选择一个项目和会话

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 等待主界面加载完成
4. 在消息输入区域找到思维模式选择器
5. 观察选择器显示

## 预期结果
- 选择器显示在输入框附近
- 显示当前选中的模式图标（Brain 图标变体）
- 鼠标悬停时显示 tooltip 说明
- 选择器为可点击状态

## 验证方式
```javascript
// 检查思维模式选择器是否存在
const thinkingSelector = document.querySelector('[class*="ThinkingMode"]') ||
                         document.querySelector('button[title*="thinking" i], button[aria-label*="thinking" i]');
thinkingSelector !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 思维模式按钮 | `button[title*="thinking" i], button[aria-label*="thinking" i]` | 包含 Brain 图标的按钮 |
| Brain 图标 | `svg[class*="lucide-brain"]` | Lucide Brain 图标 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 查找选择器 | `agent-browser snapshot` | `document.querySelector('button svg[class*="brain"]')?.closest('button')` | 2 |

## 资源依赖
- [x] 需要登录
- [x] 需要特定数据（有可用会话）
- [ ] 依赖前置测试

## 清理步骤
无需清理

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [ ] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`ThinkingModeSelector-1-[步骤]-[时间戳].png`

## 备注
- 选择器通常在输入框工具栏中
- 默认模式可能是 "none" 或 "think"

---

# 测试 2：打开思维模式下拉菜单

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 1」执行完成

## 测试步骤
1. 点击思维模式选择器按钮
2. 观察下拉菜单弹出
3. 检查所有可用的模式选项

## 预期结果
- 下拉菜单正确显示
- 显示 5 种思维模式选项
- 每个选项有图标、名称和描述
- 当前选中模式有选中标记

## 验证方式
```javascript
// 检查下拉菜单是否显示
const dropdown = document.querySelector('[class*="absolute"][class*="mt-"], [role="menu"]');
const modeOptions = dropdown?.querySelectorAll('button, [role="menuitem"]');
dropdown !== null && modeOptions?.length >= 4
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 下拉菜单 | `.absolute.mt-2, [role="menu"]` | `div.bg-white.shadow` |
| 模式选项 | `.absolute button, [role="menuitem"]` | 菜单内的按钮 |
| 选中标记 | `svg[class*="check"], .text-blue-600` | 选中项的图标 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击选择器 | `agent-browser click @ref` | `document.querySelector('button svg[class*="brain"]')?.closest('button').click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
保持菜单打开

## 预估时间
20秒

## 截图要求
- [ ] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`ThinkingModeSelector-2-[步骤]-[时间戳].png`

## 备注
- 5 种模式：none, think, think-hard, think-harder, ultrathink
- 每种模式有不同的 token 预算

---

# 测试 3：切换到深度思考模式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 思维模式下拉菜单已打开
- 依赖「测试 2」执行完成

## 测试步骤
1. 在模式列表中找到 "深度思考" / "think-hard" 选项
2. 点击该选项
3. 观察选择器显示更新

## 预期结果
- 点击后下拉菜单关闭
- 选择器图标变化（反映新模式）
- 模式设置已保存到 localStorage

## 验证方式
```javascript
// 检查模式是否切换成功
const savedMode = localStorage.getItem('thinkingMode') ||
                  sessionStorage.getItem('thinkingMode');
savedMode === 'think-hard' || savedMode === 'think_hard'
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 深度思考选项 | `button:contains("think-hard"), [role="menuitem"]:contains("Hard")` | 包含 "hard" 文本的按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击模式选项 | `agent-browser click @ref` | `Array.from(document.querySelectorAll('button')).find(b => b.textContent.toLowerCase().includes('hard'))?.click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理（后续测试会切换模式）

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`ThinkingModeSelector-3-[步骤]-[时间戳].png`

## 备注
- think-hard 模式有更高的 token 预算
- 图标应显示填充的大脑图标

---

# 测试 4：切换回无扩展思考模式

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 当前为 think-hard 模式
- 依赖「测试 3」执行完成

## 测试步骤
1. 点击思维模式选择器打开菜单
2. 找到 "无扩展思考" / "none" 选项
3. 点击该选项
4. 观察选择器恢复默认状态

## 预期结果
- 模式切换回 none
- 选择器图标恢复默认（空心大脑）
- 设置已保存

## 验证方式
```javascript
// 检查模式是否为 none
const savedMode = localStorage.getItem('thinkingMode') ||
                  sessionStorage.getItem('thinkingMode');
savedMode === 'none' || savedMode === null || savedMode === ''
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 思维模式按钮 | `button svg[class*="brain"]` | 包含 Brain 图标的按钮 |
| None 选项 | `button:contains("none"), [role="menuitem"]:contains("None")` | 包含 "none" 文本的按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 打开菜单 | `agent-browser click @ref` | 使用 JS 点击按钮 | 2 |
| 点击 None 选项 | `agent-browser click @ref` | `Array.from(document.querySelectorAll('button')).find(b => b.textContent.toLowerCase().includes('none'))?.click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
模式已恢复默认，无需额外清理

## 预估时间
25秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`ThinkingModeSelector-4-[步骤]-[时间戳].png`

## 备注
- none 模式禁用扩展思考功能
- 响应速度最快但思考深度最低

---

# 测试 5：模式 Tooltip 显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 思维模式选择器可见
- 依赖「测试 4」执行完成

## 测试步骤
1. 将鼠标悬停在思维模式选择器上
2. 等待 tooltip 显示
3. 检查 tooltip 内容

## 预期结果
- 悬停后显示 tooltip
- Tooltip 显示当前模式名称
- Tooltip 可能包含模式简要说明
- Tooltip 在移开鼠标后消失

## 验证方式
```javascript
// 检查 tooltip 是否显示
const tooltip = document.querySelector('[role="tooltip"], [class*="tooltip"], [class*="Tooltip"]');
tooltip !== null && tooltip.textContent.length > 0
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 思维模式按钮 | `button svg[class*="brain"]` | title 属性包含模式信息 |
| Tooltip | `[role="tooltip"], [class*="tooltip"]` | 悬浮提示元素 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 悬停按钮 | `agent-browser hover @ref` | `element.dispatchEvent(new MouseEvent('mouseenter'))` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
移开鼠标，关闭 tooltip

## 预估时间
15秒

## 截图要求
- [ ] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`ThinkingModeSelector-5-[步骤]-[时间戳].png`

## 备注
- Tooltip 可能使用 title 属性或自定义组件实现
- 可能需要等待一小段时间 tooltip 才会显示
