# LanguageSelector 组件测试脚本

## 组件概述
语言选择器组件，允许用户切换应用界面的显示语言。支持多种语言（中文、英文、日文、韩文、德文、法文、西班牙文、俄文），使用 i18next 实现国际化。组件有紧凑模式和完整模式，点击显示下拉菜单选择语言。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：语言切换测试需要保持登录状态，复用会话可提高效率。

---

# 测试 1：语言选择器显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 在设置面板中找到语言选择器
4. 观察当前选中语言的显示

## 预期结果
- 语言选择器显示在设置界面中
- 显示当前选中的语言（Globe 图标 + 语言名称）
- 选择器为可点击状态（有 hover 效果）

## 验证方式
```javascript
// 检查语言选择器是否存在
const languageSelector = document.querySelector('combobox') ||
                         document.querySelector('button svg[class*="lucide-globe"]')?.closest('button') ||
                         document.querySelector('[class*="LanguageSelector"]');
languageSelector !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 语言选择器按钮 | `button:has(svg[class*="lucide-globe"]), combobox` | `svg[class*="lucide-globe"]` |
| Globe 图标 | `svg[class*="lucide-globe"]` | Lucide Globe 图标 |
| 当前语言文本 | 语言选择器按钮内的 span | `button span` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 查找语言选择器 | `agent-browser snapshot` | `document.querySelector('button:has(svg)')` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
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

截图命名规范：`LanguageSelector-1-[步骤]-[时间戳].png`

## 备注
- 紧凑模式只显示图标，完整模式显示图标+文字
- 语言选择器通常在快速设置面板中

---

# 测试 2：打开语言下拉菜单

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 1」执行完成

## 测试步骤
1. 点击语言选择器按钮
2. 观察下拉菜单弹出
3. 检查可用语言列表

## 预期结果
- 点击后下拉菜单显示
- 菜单包含所有支持的语言
- 当前选中的语言有选中标记
- 菜单位置正确（在按钮附近）

## 验证方式
```javascript
// 检查下拉菜单是否显示
const dropdown = document.querySelector('[class*="absolute"][class*="mt-2"], [role="menu"]');
const languageOptions = dropdown?.querySelectorAll('button, [role="menuitem"]');
dropdown !== null && languageOptions?.length >= 5
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 下拉菜单 | `.absolute.mt-2, [role="menu"]` | `div.bg-white.shadow` |
| 语言选项 | `.absolute button, [role="menuitem"]` | 菜单内的按钮 |
| 选中语言标记 | `.text-blue-600, svg[class*="check"]` | 选中项的图标/样式 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击语言选择器 | `agent-browser click @ref` | `document.querySelector('combobox').click()` | 2 |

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

截图命名规范：`LanguageSelector-2-[步骤]-[时间戳].png`

## 备注
- 支持的语言：中文、English、日本語、한국어、Deutsch、Français、Español、Русский
- 菜单使用绝对定位

---

# 测试 3：切换到英文

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 语言下拉菜单已打开
- 依赖「测试 2」执行完成

## 测试步骤
1. 在语言列表中找到 "English" 选项
2. 点击 "English" 选项
3. 观察界面语言变化

## 预期结果
- 点击后下拉菜单关闭
- 界面文字切换为英文
- 语言选择器显示 "English"
- 其他界面元素文字也变为英文

## 验证方式
```javascript
// 检查语言是否切换成功
const htmlLang = document.documentElement.lang;
const i18nLang = localStorage.getItem('i18nextLng');
htmlLang === 'en' || i18nLang === 'en' || i18nLang?.startsWith('en')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| English 选项 | `button:contains("English"), [role="menuitem"]:contains("English")` | 包含 "English" 文本的按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 点击 English 选项 | `agent-browser click @ref` | `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('English'))?.click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理（后续测试会切换回中文）

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`LanguageSelector-3-[步骤]-[时间戳].png`

## 备注
- i18next 会保存语言设置到 localStorage
- 语言切换是即时的，无需刷新页面

---

# 测试 4：切换回中文

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 当前语言为英文
- 依赖「测试 3」执行完成

## 测试步骤
1. 点击语言选择器打开下拉菜单
2. 找到 "中文" 选项
3. 点击 "中文" 选项
4. 观察界面语言变化

## 预期结果
- 界面文字切换回中文
- 语言选择器显示 "中文"
- 语言设置已保存

## 验证方式
```javascript
// 检查语言是否切换为中文
const i18nLang = localStorage.getItem('i18nextLng');
i18nLang === 'zh' || i18nLang?.startsWith('zh')
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 语言选择器 | `combobox, button:has(svg[class*="globe"])` | 包含 Globe 图标的按钮 |
| 中文选项 | `button:contains("中文"), [role="menuitem"]:contains("中文")` | 包含 "中文" 文本的按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 打开语言菜单 | `agent-browser click @ref` | `document.querySelector('combobox').click()` | 2 |
| 点击中文选项 | `agent-browser click @ref` | `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('中文'))?.click()` | 2 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 3）

## 清理步骤
语言已恢复为中文，无需额外清理

## 预估时间
25秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`LanguageSelector-4-[步骤]-[时间戳].png`

## 备注
- 语言设置持久化到 localStorage
- 刷新页面后语言设置应保持

---

# 测试 5：语言设置持久化

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 刚完成语言切换操作
- 依赖「测试 4」执行完成

## 测试步骤
1. 记录当前语言设置
2. 刷新页面
3. 检查语言设置是否保持

## 预期结果
- 刷新后语言设置保持不变
- localStorage 中的语言设置存在
- 界面显示与刷新前一致

## 验证方式
```javascript
// 检查语言设置是否持久化
const savedLang = localStorage.getItem('i18nextLng');
savedLang !== null && savedLang.length > 0
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 语言选择器 | `combobox, button:has(svg[class*="globe"])` | 包含 Globe 图标的按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) | 重试次数 |
|------|----------|---------------|----------|
| 刷新页面 | `agent-browser reload` | `location.reload()` | 1 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
无需清理

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 关键操作后截图（状态变化 - 视觉回归基线）
- [x] 测试结束时截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图（用于调试）

截图命名规范：`LanguageSelector-5-[步骤]-[时间戳].png`

## 备注
- 语言键名: i18nextLng
- 可能需要重新登录后再检查（如果刷新导致登出）
