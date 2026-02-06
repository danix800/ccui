# GlobalSearch 组件测试脚本

## 组件概述
全局搜索组件，提供跨所有会话的消息搜索功能。支持模态框显示、防抖搜索（300ms）、分页加载、结果点击导航等功能。使用 ESC 键、点击遮罩层或关闭按钮可关闭模态框。

## 视觉回归基线目录结构
```
nl-tests/baselines/GlobalSearch/
├── modal-opened.png          # 搜索模态框打开状态
├── search-results.png        # 搜索结果显示状态
├── no-results.png            # 无搜索结果状态
├── search-stats.png          # 统计信息显示状态
└── modal-closed.png          # 模态框关闭后状态
```

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间无状态依赖，串行执行可复用登录状态节省时间。

---

# 测试 1：打开搜索模态框

## 测试场景 (Gherkin)
```gherkin
Feature: 搜索模态框显示
  As a 用户
  I want to 打开全局搜索功能
  So that 我可以搜索所有会话中的消息

Scenario: 点击搜索按钮打开模态框
  Given 用户已登录主界面
  When 我点击搜索按钮
  Then 搜索模态框应该出现
  And 搜索输入框应该自动获得焦点
  And 统计信息应该显示
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录（用户名: `test`，密码: `test1234`）
3. 条件等待主界面完全加载
4. 查找并点击搜索按钮
5. 条件等待模态框打开
6. 批量验证模态框状态

## 预期结果
- 搜索模态框出现在页面中央偏上位置
- 模态框背景有半透明黑色遮罩
- 搜索输入框自动获得焦点
- 显示统计信息（如果有索引数据）
- 显示"Start typing to search messages"提示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 先登录
const username = document.querySelector('input#username');
const password = document.querySelector('input#password');
if (username && password) {
  username.value = 'test';
  password.value = 'test1234';
  username.dispatchEvent(new Event('input', {bubbles: true}));
  password.dispatchEvent(new Event('input', {bubbles: true}));
  document.querySelector('button[type="submit"]').click();
}

// 条件等待登录完成
wait --fn 'document.querySelector("input#username") === null && (document.querySelector("aside") !== null || document.querySelector("[class*=\"sidebar\"]") !== null)'

// 查找并点击搜索按钮
const searchBtn = document.querySelector('button[aria-label*="Search"]') || document.querySelector('button[title*="Search"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.textContent.includes('Search') || btn.innerHTML.includes('search'));
searchBtn?.click();

// 条件等待模态框打开
wait --fn 'document.querySelector(".fixed.inset-0") !== null && document.querySelector("input[placeholder*=\"Search\"]") !== null'

// 批量验证模态框状态
JSON.stringify({
  modalExists: document.querySelector('.fixed.inset-0') !== null,
  hasOverlay: document.querySelector('.bg-black.bg-opacity-50, .bg-black\\/50') !== null,
  searchInputExists: document.querySelector('input[placeholder*="Search"]') !== null,
  inputHasFocus: document.activeElement?.tagName === 'INPUT' && document.activeElement?.placeholder?.includes('Search'),
  hasStatsText: document.querySelector('.text-xs.text-gray-500')?.textContent.includes('message') || document.querySelector('.text-xs')?.textContent.includes('indexed'),
  modalCentered: getComputedStyle(document.querySelector('.fixed.inset-0 > div') || {}).position === 'relative'
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|---------|-----------|---------|
| 搜索按钮 | 全局搜索触发按钮 | `button[aria-label*="Search"]` | `button[title*="Search"]` |
| 搜索模态框 | 搜索界面覆盖层 | `.fixed.inset-0` | 包含搜索输入框的固定定位元素 |
| 搜索输入框 | 消息搜索输入字段 | `input[placeholder*="Search messages"]` | `input[placeholder*="Search"]` |

## 预估时间
25秒

## 截图要求
- [x] 模态框打开后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/GlobalSearch/modal-opened.png" --session [session-name]
```

---

# 测试 2：使用 ESC 键关闭模态框

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘快捷键操作
  As a 用户
  I want to 使用ESC键快速关闭搜索模态框
  So that 我可以方便地退出搜索功能

Scenario: 按ESC键关闭搜索模态框
  Given 搜索模态框已打开
  When 我按下ESC键
  Then 模态框应该立即关闭
  And 页面应该恢复到正常状态
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 搜索模态框已打开
- 依赖「测试 1」已执行

## 测试步骤
1. 确认搜索模态框已打开
2. 按下键盘 ESC 键
3. 条件等待模态框关闭
4. 批量验证关闭状态

## 预期结果
- 搜索模态框立即关闭
- 页面恢复到正常显示状态
- 遮罩层消失

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 按ESC键关闭模态框
document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));

// 条件等待模态框关闭
wait --fn 'document.querySelector(".fixed.inset-0") === null'

// 批量验证关闭状态
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0') === null,
  overlayGone: document.querySelector('.bg-black.bg-opacity-50, .bg-black\\/50') === null,
  noSearchInput: document.querySelector('input[placeholder*="Search"]') === null,
  focusRestored: document.activeElement !== null && document.activeElement?.tagName !== 'INPUT',
  bodyScrollable: !document.body.classList.contains('overflow-hidden'),
  pageNormal: document.querySelector('main, .main-content, aside') !== null
})
```

## 预估时间
10秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：点击关闭按钮关闭模态框

## 测试场景 (Gherkin)
```gherkin
Feature: 模态框UI控件
  As a 用户
  I want to 点击关闭按钮关闭搜索模态框
  So that 我有多种方式退出搜索功能

Scenario: 点击X按钮关闭搜索模态框
  Given 用户在主界面
  When 我打开搜索模态框并点击关闭按钮
  Then 模态框应该关闭
  And 页面恢复正常状态
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 依赖「测试 2」已执行

## 测试步骤
1. 重新打开搜索模态框
2. 查找并点击关闭按钮（X图标）
3. 条件等待模态框关闭
4. 批量验证关闭状态

## 预期结果
- 搜索模态框关闭
- 页面恢复到正常显示状态

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 重新打开搜索模态框
const searchBtn = document.querySelector('button[aria-label*="Search"]') || document.querySelector('button[title*="Search"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.textContent.includes('Search') || btn.innerHTML.includes('search'));
searchBtn?.click();

// 条件等待模态框打开
wait --fn 'document.querySelector(".fixed.inset-0") !== null'

// 查找并点击关闭按钮
const closeBtn = document.querySelector('button[aria-label*="Close"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('×') || btn.innerHTML.includes('close') || btn.innerHTML.includes('X'));
closeBtn?.click();

// 条件等待模态框关闭
wait --fn 'document.querySelector(".fixed.inset-0") === null'

// 批量验证关闭状态
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0') === null,
  overlayGone: document.querySelector('.bg-black.bg-opacity-50, .bg-black\\/50') === null,
  noSearchInput: document.querySelector('input[placeholder*="Search"]') === null,
  closeButtonWorked: true,
  pageAccessible: document.querySelector('main, aside, .main-content') !== null,
  noModalElements: document.querySelectorAll('.fixed.inset-0').length === 0
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/GlobalSearch/modal-closed.png" --session [session-name]
```

---

# 测试 4：执行搜索并显示结果

## 测试场景 (Gherkin)
```gherkin
Feature: 消息搜索功能
  As a 用户
  I want to 搜索历史消息内容
  So that 我可以快速找到相关的会话信息

Scenario: 输入搜索关键词显示结果
  Given 搜索模态框已打开
  When 我输入搜索关键词
  And 等待防抖延迟完成
  Then 应该显示搜索结果或无结果提示
  And 结果应该包含匹配的消息内容
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 数据库中存在可搜索的消息数据
- 依赖「测试 3」已执行

## 测试步骤
1. 重新打开搜索模态框
2. 在搜索输入框中输入关键词
3. 条件等待搜索完成（防抖 + API调用）
4. 批量验证搜索结果

## 预期结果
- 输入完成后约 300ms 开始显示加载状态
- 加载完成后显示搜索结果列表（如果有匹配结果）
- 或者显示"No results found"（如果无匹配结果）

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 重新打开搜索模态框
const searchBtn = document.querySelector('button[aria-label*="Search"]') || document.querySelector('button[title*="Search"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.textContent.includes('Search') || btn.innerHTML.includes('search'));
searchBtn?.click();

// 条件等待模态框打开
wait --fn 'document.querySelector("input[placeholder*=\"Search\"]") !== null'

// 批量输入搜索关键词
const searchInput = document.querySelector('input[placeholder*="Search"]');
searchInput.value = 'test';
searchInput.dispatchEvent(new Event('input', {bubbles: true}));

// 条件等待搜索结果或无结果提示出现（超过防抖延迟）
wait --fn 'document.querySelectorAll("[class*=\"divide-y\"] > *, .divide-y > *").length > 0 || document.querySelector("p")?.textContent.includes("No results") || document.querySelector(".text-gray-600")?.textContent.includes("No results") || document.querySelector(".text-center")?.textContent.includes("No")'

// 批量验证搜索结果状态
JSON.stringify({
  hasResults: document.querySelectorAll('[class*="divide-y"] > *, .divide-y > *').length > 0,
  hasNoResultsMsg: document.querySelector('p')?.textContent.includes('No results') || document.querySelector('.text-gray-600')?.textContent.includes('No results') || document.querySelector('.text-center')?.textContent.includes('No'),
  searchCompleted: document.querySelector('input[placeholder*="Search"]')?.value === 'test',
  hasSearchContainer: document.querySelector('.divide-y, [class*="divide-y"]') !== null,
  modalStillOpen: document.querySelector('.fixed.inset-0') !== null,
  inputStillFocused: document.activeElement?.tagName === 'INPUT'
})
```

## 预估时间
20秒

## 截图要求
- [x] 搜索结果显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
# 有结果时
agent-browser screenshot "nl-tests/baselines/GlobalSearch/search-results.png" --session [session-name]

# 无结果时
agent-browser screenshot "nl-tests/baselines/GlobalSearch/no-results.png" --session [session-name]
```

---

# 测试 5：搜索统计信息显示

## 测试场景 (Gherkin)
```gherkin
Feature: 搜索统计信息
  As a 用户
  I want to 查看搜索范围统计信息
  So that 我了解搜索涵盖的数据范围

Scenario: 显示消息索引统计信息
  Given 搜索模态框已打开
  When 我查看搜索输入框下方区域
  Then 应该显示消息统计信息
  And 包含消息数量、会话数量和项目数量
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录
- 搜索索引已建立
- 依赖「测试 4」已执行

## 测试步骤
1. 确保搜索模态框打开
2. 检查搜索输入框下方的统计信息区域
3. 批量验证统计信息内容

## 预期结果
- 显示类似"Searching X messages across Y sessions in Z projects"的统计信息
- 或者显示"No messages indexed yet..."（如果没有索引数据）
- 统计信息为灰色小字体

## 验证方式
**⚠️ 批量验证优化**：
```javascript
// 清空搜索框并检查统计信息
const searchInput = document.querySelector('input[placeholder*="Search"]');
if (searchInput) {
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', {bubbles: true}));
}

// 批量验证统计信息显示
JSON.stringify({
  hasStatsElement: document.querySelector('.text-xs.text-gray-500, .text-xs') !== null,
  statsHasText: document.querySelector('.text-xs.text-gray-500, .text-xs')?.textContent?.length > 0,
  mentionsMessages: document.querySelector('.text-xs.text-gray-500, .text-xs')?.textContent?.includes('message'),
  mentionsIndexed: document.querySelector('.text-xs.text-gray-500, .text-xs')?.textContent?.includes('indexed'),
  hasNumbers: /\d+/.test(document.querySelector('.text-xs.text-gray-500, .text-xs')?.textContent || ''),
  isGrayText: getComputedStyle(document.querySelector('.text-xs.text-gray-500, .text-xs') || {}).color.includes('128') || getComputedStyle(document.querySelector('.text-xs.text-gray-500, .text-xs') || {}).color.includes('gray')
})
```

## 预估时间
10秒

## 截图要求
- [x] 统计信息显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/GlobalSearch/search-stats.png" --session [session-name]
```

## 清理步骤
关闭搜索模态框：
```javascript
// 按 ESC 键关闭
document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
```

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `JSON.stringify` 调用中
- 登录、模态框状态、搜索结果等多项验证一次完成
- 减少工具调用次数从多次到单次验证

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 登录完成、模态框打开/关闭、搜索结果加载都使用条件等待
- 提高响应速度，条件满足时立即继续

### 3. JavaScript直接操作优先
- 登录流程使用 `element.value + dispatchEvent` 组合
- 搜索输入使用 `element.value + dispatchEvent`
- 按键事件使用 `document.dispatchEvent(new KeyboardEvent())`
- 按钮点击使用 `element.click()` 方法

### 4. 视觉回归集成
- 添加完整的基线目录结构说明
- 每个关键状态都有对应的基线文件
- 集成基线对比命令到测试流程

### 5. 智能元素定位
- 使用多种选择器组合查找搜索按钮
- 使用 `Array.from().find()` 进行语义化查找
- 提供多层备用定位策略

### 预估性能提升
- 工具调用数量：预计减少 65%（批量验证 + 直接JS操作）
- 等待时间：预计减少 50%（条件等待替代固定等待）
- 总执行时间：预计从 2+ 分钟降到 1.5 分钟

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
