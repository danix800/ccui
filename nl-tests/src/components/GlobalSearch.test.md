# GlobalSearch 组件测试脚本

## 组件概述
全局搜索组件，提供跨所有会话的消息搜索功能。支持模态框显示、防抖搜索（300ms）、分页加载、结果点击导航等功能。使用 ESC 键、点击遮罩层或关闭按钮可关闭模态框。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间无状态依赖，串行执行可复用登录状态节省时间。

---

# 测试 1：打开搜索模态框

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 找到触发搜索的按钮（通常在顶部工具栏）
4. 点击搜索按钮

## 预期结果
- 搜索模态框出现在页面中央偏上位置
- 模态框背景有半透明黑色遮罩
- 搜索输入框自动获得焦点
- 显示统计信息（如果有索引数据）
- 显示"Start typing to search messages"提示

## 验证方式
```javascript
// 检查搜索模态框是否打开
const searchModal = document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50');
const searchInput = document.querySelector('input[placeholder*="Search messages"]');
searchModal !== null && searchInput !== null && document.activeElement === searchInput
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 搜索按钮 | `button[aria-label*="Search"]` | 工具栏中的 Search 图标按钮 |
| 搜索模态框 | `.fixed.inset-0.bg-black.bg-opacity-50` | 包含搜索输入框的固定定位元素 |
| 搜索输入框 | `input[placeholder*="Search messages"]` | 模态框内的 input 元素 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击搜索按钮 | `agent-browser click @ref` | `document.querySelector('button[aria-label*="Search"]').click()` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [ ] 依赖前置测试

## 清理步骤
测试完成后关闭搜索模态框

## 预估时间
30秒

## 备注
- 模态框宽度最大为 max-w-3xl
- 模态框高度最大为 max-h-[80vh]

---

# 测试 2：使用 ESC 键关闭模态框

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 搜索模态框已打开
- 依赖「测试 1」已执行

## 测试步骤
1. 确认搜索模态框已打开
2. 按下键盘 ESC 键
3. 观察模态框是否关闭

## 预期结果
- 搜索模态框立即关闭
- 页面恢复到正常显示状态
- 遮罩层消失

## 验证方式
```javascript
// 检查模态框是否已关闭
const searchModal = document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50');
searchModal === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 搜索模态框 | `.fixed.inset-0.bg-black.bg-opacity-50` | 应为 null |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 按 ESC 键 | `agent-browser press "Escape"` | `document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))` |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 1）

## 清理步骤
无需清理

## 预估时间
15秒

## 备注
- ESC 键处理使用 capture phase 以确保最早拦截

---

# 测试 3：点击关闭按钮关闭模态框

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 2」已执行

## 测试步骤
1. 重新打开搜索模态框
2. 找到搜索输入框右侧的关闭按钮（X 图标）
3. 点击关闭按钮

## 预期结果
- 搜索模态框关闭
- 页面恢复到正常显示状态

## 验证方式
```javascript
// 检查模态框是否已关闭
const searchModal = document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50');
searchModal === null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 关闭按钮 | 搜索输入框右侧的 X 图标按钮 | `button` 包含 X/Close 图标 |
| 搜索按钮 | `button[aria-label*="Search"]` | 工具栏中的搜索按钮 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 点击关闭按钮 | `agent-browser click @ref` | 找到 X 图标按钮并点击 |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 2）

## 清理步骤
无需清理

## 预估时间
20秒

## 备注
- 关闭按钮是一个 X 图标（Lucide X 组件）

---

# 测试 4：执行搜索并显示结果

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 数据库中存在可搜索的消息数据
- 依赖「测试 3」已执行

## 测试步骤
1. 重新打开搜索模态框
2. 在搜索输入框中输入关键词（如 "test"）
3. 等待 500ms 以上（超过 300ms 防抖延迟）
4. 观察搜索结果

## 预期结果
- 输入完成后约 300ms 开始显示加载状态
- 加载完成后显示搜索结果列表（如果有匹配结果）
- 或者显示"No results found"（如果无匹配结果）

## 验证方式
```javascript
// 检查是否有搜索结果或无结果提示
const results = document.querySelectorAll('[class*="divide-y"] > *');
const noResults = document.querySelector('p:contains("No results")') || document.querySelector('.text-gray-600');
results.length > 0 || noResults !== null
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 搜索输入框 | `input[placeholder*="Search messages"]` | 模态框内的 input |
| 搜索结果列表 | `.divide-y.divide-gray-200` | 结果容器 |
| 无结果提示 | `p.text-gray-600` | 包含 "No results" 文字 |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 输入搜索词 | `agent-browser type @ref "test"` | `document.querySelector('input[placeholder*="Search"]').value = 'test'; document.querySelector('input[placeholder*="Search"]').dispatchEvent(new Event('input', {bubbles: true}))` |

## 资源依赖
- [x] 需要登录
- [x] 需要特定数据（可搜索的消息）
- [x] 依赖前置测试（测试 3）

## 清理步骤
清空搜索输入框

## 预估时间
30秒

## 备注
- 搜索使用 300ms 防抖延迟
- API 请求包含 limit=20 和 offset=0 参数

---

# 测试 5：搜索统计信息显示

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 搜索索引已建立
- 依赖「测试 4」已执行

## 测试步骤
1. 确保搜索模态框打开
2. 查看搜索输入框下方的统计信息

## 预期结果
- 显示类似"Searching X messages across Y sessions in Z projects"的统计信息
- 或者显示"No messages indexed yet..."（如果没有索引数据）
- 统计信息为灰色小字体

## 验证方式
```javascript
// 检查统计信息是否显示
const stats = document.querySelector('.text-xs.text-gray-500');
stats !== null && (stats.textContent.includes('messages') || stats.textContent.includes('indexed'))
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 统计信息 | `.text-xs.text-gray-500` | `.mt-2.text-xs` |

## 交互策略
| 操作 | 首选方式 | 回退方式 (JS) |
|------|----------|---------------|
| 无交互 | N/A | N/A |

## 资源依赖
- [x] 需要登录
- [ ] 需要特定数据
- [x] 依赖前置测试（测试 4）

## 清理步骤
关闭搜索模态框：
```javascript
// 按 ESC 或点击关闭按钮
document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
```

## 预估时间
15秒

## 备注
- 统计数据来自 /api/search/stats 接口
- 数字使用 toLocaleString 格式化显示
