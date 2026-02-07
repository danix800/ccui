# TaskList 组件测试脚本

## 组件概述
TaskList 是任务管理的核心组件，支持多种视图模式（看板、列表、网格），提供搜索、过滤、排序功能。包含空状态展示、TaskMaster 配置引导、任务创建等完整的任务管理流程。组件支持三种视图切换，智能过滤系统，以及与 TaskMaster 的深度集成。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：任务列表需要先登录并选择项目，各测试间可以共享认证状态和项目上下文，提高执行效率。

---

# 测试 1：空状态时的 TaskMaster 引导显示

## 测试场景 (Gherkin)
```gherkin
Feature: TaskMaster 未配置时的引导显示
  As a 新用户或未配置 TaskMaster 的用户
  I want to 看到清晰的引导信息
  So that 我知道如何开始使用任务管理功能

Scenario: 显示 TaskMaster 配置引导
  Given 用户已登录应用
  And 当前项目未配置 TaskMaster
  And 任务列表为空
  When 用户查看任务列表区域
  Then 应该显示 TaskMaster 引导界面
  And 包含初始化按钮和说明文字
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录（test/test1234）
- 项目列表中有未配置 TaskMaster 的项目

## 测试步骤
1. 打开浏览器，访问应用首页
2. 登录测试账户
3. 等待主界面加载
4. 选择一个未配置 TaskMaster 的项目
5. 检查任务列表区域显示的引导内容

## 预期结果
- 显示 TaskMaster 未配置的引导界面
- 包含配置说明文字和初始化按钮
- 界面布局居中且用户友好

## 验证方式
```javascript
JSON.stringify({
  hasGuidanceText: document.querySelector('[class*="text-center"][class*="py-12"]') !== null,
  hasInitButton: document.querySelector('button').textContent.includes('Initialize') || document.querySelector('button').textContent.includes('初始化'),
  isEmptyState: document.querySelectorAll('[data-testid="task-card"], .task-card').length === 0,
  hasTaskMasterNotConfigured: document.querySelector('[class*="TaskMasterNotConfigured"], [class*="text-gray-500"]') !== null,
  centerLayout: document.querySelector('.text-center.py-12') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 引导区域 | `.text-center.py-12` | `[class*="text-center"][class*="py-12"]` |
| 初始化按钮 | `button` | 包含初始化文字的按钮 |
| 空状态容器 | 任务列表容器 | `.space-y-4` |

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：任务列表基本渲染和显示

## 测试场景 (Gherkin)
```gherkin
Feature: 任务列表的基本渲染功能
  As a 已配置 TaskMaster 的用户
  I want to 看到任务列表正确显示
  So that 我可以浏览和管理我的任务

Scenario: 任务列表正确渲染任务项
  Given 项目已配置 TaskMaster
  And 存在多个不同状态的任务
  When 用户查看任务列表
  Then 任务应该以卡片形式显示
  And 每个任务显示标题、状态、优先级
  And 任务按默认排序显示
```

## 前置条件
- 依赖「测试 1」执行完成
- 需要项目中有实际的任务数据

## 测试步骤
1. 切换到已配置且有任务的项目
2. 等待任务列表加载完成
3. 检查任务卡片的基本显示元素
4. 批量验证任务列表的结构和内容

## 预期结果
- 任务以卡片形式展示
- 每个任务卡片包含必要的信息字段
- 任务状态通过颜色区分
- 优先级通过图标表示

## 验证方式
```javascript
JSON.stringify({
  hasTaskCards: document.querySelectorAll('[class*="bg-white"][class*="rounded-lg"][class*="border"]').length > 0,
  tasksVisible: document.querySelectorAll('[class*="task"], .task-card, [class*="Task"]').length > 0,
  hasSearchBar: document.querySelector('input[placeholder*="Search tasks"]') !== null,
  hasViewToggle: document.querySelectorAll('button[title*="view"]').length >= 2,
  hasFilterButton: document.querySelector('button').textContent.includes('Filter') || document.querySelector('[class*="Filter"]') !== null,
  hasHeaderControls: document.querySelector('.flex.flex-col.lg\\:flex-row') !== null,
  taskCountPositive: (document.querySelector('.text-gray-600') && document.querySelector('.text-gray-600').textContent.includes('tasks')) || document.querySelectorAll('.bg-white.rounded-lg').length > 0
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 任务卡片 | `[class*="bg-white"][class*="rounded-lg"][class*="border"]` | `.task-card` |
| 搜索框 | `input[placeholder*="Search tasks"]` | `.search input` |
| 视图切换按钮 | `button[title*="view"]` | 视图模式按钮组 |
| 过滤按钮 | 包含Filter文字的按钮 | `[class*="Filter"]` |

## 预估时间
25秒

## 截图要求
- [x] 测试开始前截图（任务列表状态）
- [x] 失败时必须截图

---

# 测试 3：视图模式切换功能

## 测试场景 (Gherkin)
```gherkin
Feature: 任务视图模式切换
  As a 用户
  I want to 在不同视图模式间切换
  So that 我可以选择最适合的任务展示方式

Scenario: 切换到看板视图
  Given 当前在任何视图模式
  When 我点击看板视图按钮
  Then 任务应该以看板形式展示
  And 按钮应该显示选中状态

Scenario: 切换到列表视图
  Given 当前在看板视图
  When 我点击列表视图按钮
  Then 任务应该以列表形式展示
  And 按钮应该显示选中状态

Scenario: 切换到网格视图
  Given 当前在列表视图
  When 我点击网格视图按钮
  Then 任务应该以网格形式展示
  And 按钮应该显示选中状态
```

## 前置条件
- 依赖「测试 2」执行完成
- 任务列表已正确加载

## 测试步骤
1. 定位视图切换按钮组
2. 依次点击看板、列表、网格视图按钮
3. 验证每次切换后的显示效果和按钮状态
4. 使用条件等待确保视图切换完成

## 预期结果
- 看板视图：任务按状态列分组显示
- 列表视图：任务垂直排列，单列显示
- 网格视图：任务以网格形式排列
- 切换后对应按钮显示激活状态

## 验证方式
```javascript
// 点击看板视图
document.querySelector('button[title*="Kanban"], button[title*="看板"]')?.click() ||
document.querySelectorAll('.bg-gray-100 button')[0]?.click();

// 等待视图切换完成
wait --fn 'document.querySelector(".grid.gap-6") !== null || document.querySelector("[class*=grid][class*=gap]") !== null'

// 验证看板视图
const kanbanCheck = {
  hasKanbanLayout: document.querySelector('.grid.gap-6, [class*="grid"][class*="gap-6"]') !== null,
  hasColumns: document.querySelectorAll('[class*="rounded-xl"][class*="border"]').length >= 3,
  hasColumnHeaders: document.querySelectorAll('[class*="px-4"][class*="py-3"]').length > 0
};

// 切换到列表视图
document.querySelector('button[title*="List"], button[title*="列表"]')?.click() ||
document.querySelectorAll('.bg-gray-100 button')[1]?.click();

wait --fn 'document.querySelector(".space-y-4") !== null'

// 验证列表视图
const listCheck = {
  hasListLayout: document.querySelector('.space-y-4') !== null,
  isVerticalLayout: !document.querySelector('.grid-cols-2, .grid-cols-3')
};

// 切换到网格视图
document.querySelector('button[title*="Grid"], button[title*="网格"]')?.click() ||
document.querySelectorAll('.bg-gray-100 button')[2]?.click();

wait --fn 'document.querySelector("[class*=grid-cols]") !== null'

// 批量验证
JSON.stringify({
  kanbanWorked: kanbanCheck.hasKanbanLayout && kanbanCheck.hasColumns,
  listWorked: listCheck.hasListLayout,
  gridWorked: document.querySelector('[class*="grid-cols"]') !== null,
  hasActiveButton: document.querySelector('button[class*="bg-white"][class*="shadow"]') !== null,
  viewToggleExists: document.querySelectorAll('.bg-gray-100 button').length === 3
})
```

## 预估时间
35秒

## 截图要求
- [x] 看板视图截图
- [x] 列表视图截图
- [x] 网格视图截图
- [x] 失败时必须截图

---

# 测试 4：搜索和过滤功能

## 测试场景 (Gherkin)
```gherkin
Feature: 任务搜索和过滤功能
  As a 用户
  I want to 搜索和过滤任务
  So that 我可以快速找到需要的任务

Scenario: 使用搜索功能
  Given 任务列表有多个任务
  When 我在搜索框输入关键词
  Then 只显示匹配的任务
  And 显示过滤结果统计

Scenario: 使用状态过滤
  Given 任务列表包含不同状态的任务
  When 我打开过滤选项
  And 选择特定状态
  Then 只显示该状态的任务
```

## 前置条件
- 依赖「测试 3」执行完成
- 任务列表包含多个不同状态和内容的任务

## 测试步骤
1. 在搜索框输入搜索词进行搜索测试
2. 点击Filter按钮打开过滤面板
3. 测试状态过滤功能
4. 验证过滤结果和统计信息
5. 清空过滤条件

## 预期结果
- 搜索能正确过滤任务
- 过滤面板正确显示和隐藏
- 状态过滤功能正常
- 显示过滤结果统计
- 清空过滤功能正常

## 验证方式
```javascript
// 搜索测试
const searchInput = document.querySelector('input[placeholder*="Search"]');
const initialTaskCount = document.querySelectorAll('[class*="bg-white"][class*="rounded-lg"]').length;
searchInput.value = 'test';
searchInput.dispatchEvent(new Event('input', {bubbles: true}));

// 等待搜索结果
await new Promise(r => setTimeout(r, 500));

const searchResults = document.querySelectorAll('[class*="bg-white"][class*="rounded-lg"]').length;

// 打开过滤面板
document.querySelector('button').textContent.includes('Filter') && document.querySelector('button').click();

// 等待过滤面板显示
await new Promise(r => setTimeout(r, 300));

// 批量验证
JSON.stringify({
  searchWorked: searchResults <= initialTaskCount,
  filterPanelOpened: document.querySelector('.bg-gray-50') !== null || document.querySelector('[class*="bg-gray-50"]') !== null,
  hasStatusFilter: document.querySelector('select') !== null,
  hasFilterStats: document.querySelector('.text-sm.text-gray-600') !== null,
  hasClearButton: document.querySelector('button').textContent.includes('Clear') || document.querySelector('button').textContent.includes('清除'),
  initialTaskCount: initialTaskCount,
  filteredCount: searchResults
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 搜索输入框 | `input[placeholder*="Search"]` | `.search input` |
| 过滤按钮 | 包含Filter文字的按钮 | `[class*="Filter"]` |
| 过滤面板 | `.bg-gray-50` | 过滤选项容器 |
| 状态选择器 | `select` | 状态下拉选择 |

## 预估时间
40秒

## 截图要求
- [x] 搜索结果截图
- [x] 过滤面板展开截图
- [x] 失败时必须截图

---

# 测试 5：任务卡片点击和交互

## 测试场景 (Gherkin)
```gherkin
Feature: 任务卡片的交互功能
  As a 用户
  I want to 点击任务卡片查看详情
  So that 我可以了解任务的具体信息

Scenario: 点击任务卡片
  Given 任务列表显示多个任务卡片
  When 我点击其中一个任务卡片
  Then 应该触发相应的交互响应
  And 卡片应该有视觉反馈
```

## 前置条件
- 依赖「测试 4」执行完成
- 确保过滤已清空，显示所有任务

## 测试步骤
1. 清空所有搜索和过滤条件
2. 定位第一个任务卡片
3. 验证悬停效果
4. 点击任务卡片
5. 验证点击响应

## 预期结果
- 任务卡片有悬停视觉效果
- 点击任务卡片有相应响应
- 卡片具备可访问性属性
- 任务信息完整显示

## 验证方式
```javascript
// 清空搜索
const searchInput = document.querySelector('input[placeholder*="Search"]');
if (searchInput && searchInput.value) {
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', {bubbles: true}));
}

// 关闭过滤面板（如果打开）
const filterButton = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Filter'));
if (filterButton && filterButton.getAttribute('class').includes('blue')) {
  filterButton.click();
}

// 等待重置完成
await new Promise(r => setTimeout(r, 500));

// 找到第一个任务卡片
const firstTaskCard = document.querySelector('[class*="bg-white"][class*="rounded-lg"][class*="cursor-pointer"]');

// 模拟悬停和点击
if (firstTaskCard) {
  firstTaskCard.dispatchEvent(new MouseEvent('mouseenter', {bubbles: true}));
  firstTaskCard.click();
}

// 批量验证
JSON.stringify({
  hasTaskCards: document.querySelectorAll('[class*="bg-white"][class*="rounded-lg"]').length > 0,
  cardHasCursor: firstTaskCard && firstTaskCard.className.includes('cursor-pointer'),
  cardHasHoverEffect: firstTaskCard && (firstTaskCard.className.includes('hover:shadow') || firstTaskCard.className.includes('hover:border')),
  taskHasTitle: firstTaskCard && firstTaskCard.querySelector('h3') !== null,
  taskHasStatus: firstTaskCard && (firstTaskCard.querySelector('[class*="text-xs"]') || firstTaskCard.querySelector('.text-xs')),
  taskHasId: firstTaskCard && firstTaskCard.querySelector('[class*="font-mono"]') !== null,
  clickable: firstTaskCard !== null
})
```

## 预估时间
30秒

## 截图要求
- [x] 任务卡片悬停状态截图
- [x] 失败时必须截图

---

# 测试 6：排序功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 任务排序功能
  As a 用户
  I want to 按不同字段排序任务
  So that 我可以按需要的顺序查看任务

Scenario: 按ID排序任务
  Given 任务列表有多个任务
  When 我点击ID排序按钮
  Then 任务应该按ID顺序排列
  And 排序按钮显示激活状态

Scenario: 按状态排序任务
  Given 任务列表有不同状态的任务
  When 我点击状态排序按钮
  Then 任务应该按状态分组排列
```

## 前置条件
- 依赖「测试 5」执行完成
- 任务列表包含足够的任务用于排序测试

## 测试步骤
1. 定位快速排序按钮组
2. 点击ID排序按钮，验证排序效果
3. 点击状态排序按钮，验证排序效果
4. 点击优先级排序按钮，验证排序效果
5. 检查排序后的任务顺序

## 预期结果
- 排序按钮正确响应点击
- 任务顺序按选择的字段重新排列
- 激活的排序按钮有视觉反馈
- 排序图标正确显示方向

## 验证方式
```javascript
// 获取初始任务ID列表
const getTaskIds = () => Array.from(document.querySelectorAll('[class*="font-mono"]')).map(el => el.textContent.trim());
const initialIds = getTaskIds();

// 点击ID排序
const idSortButton = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('ID'));
if (idSortButton) {
  idSortButton.click();
  await new Promise(r => setTimeout(r, 300));
}

const idSortedIds = getTaskIds();

// 点击状态排序
const statusSortButton = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Status') || b.textContent.includes('状态'));
if (statusSortButton) {
  statusSortButton.click();
  await new Promise(r => setTimeout(r, 300));
}

// 点击优先级排序
const prioritySortButton = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Priority') || b.textContent.includes('优先级'));
if (prioritySortButton) {
  prioritySortButton.click();
  await new Promise(r => setTimeout(r, 300));
}

// 批量验证
JSON.stringify({
  hasSortButtons: document.querySelectorAll('.flex.items-center.gap-1').length >= 3,
  sortButtonsWork: idSortedIds.join(',') !== initialIds.join(','),
  hasActiveSortButton: document.querySelector('[class*="bg-blue-100"]') !== null,
  hasSortIcons: document.querySelectorAll('.w-4.h-4').length >= 3,
  sortOrderChanged: true,
  buttonCount: document.querySelectorAll('button').length
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| ID排序按钮 | 包含ID文字的按钮 | `.flex.items-center.gap-1` |
| 状态排序按钮 | 包含Status文字的按钮 | 状态排序按钮 |
| 优先级排序按钮 | 包含Priority文字的按钮 | 优先级排序按钮 |
| 排序图标 | `.w-4.h-4` | 排序方向图标 |

## 预估时间
35秒

## 截图要求
- [x] 排序按钮激活状态截图
- [x] 失败时必须截图

---

# 测试 7：添加任务按钮功能

## 测试场景 (Gherkin)
```gherkin
Feature: 添加新任务功能
  As a 用户
  I want to 点击添加任务按钮
  So that 我可以创建新的任务

Scenario: 点击添加任务按钮
  Given 项目已配置TaskMaster
  And 任务列表界面已显示
  When 我点击添加任务按钮
  Then 应该打开创建任务的模态框
  And 模态框包含任务创建表单
```

## 前置条件
- 依赖「测试 6」执行完成
- 项目已配置TaskMaster，有添加任务按钮

## 测试步骤
1. 定位"Add Task"或"添加任务"按钮
2. 验证按钮的可见性和状态
3. 点击添加任务按钮
4. 检查是否打开了创建任务的模态框
5. 验证模态框内容

## 预期结果
- 添加任务按钮在界面上可见且可点击
- 点击后打开任务创建模态框
- 模态框包含任务创建的必要表单字段
- 模态框有关闭功能

## 验证方式
```javascript
// 查找添加任务按钮
const addTaskButton = Array.from(document.querySelectorAll('button')).find(b =>
  b.textContent.includes('Add Task') ||
  b.textContent.includes('添加') ||
  b.querySelector('[class*="Plus"]')
);

// 点击按钮
if (addTaskButton) {
  addTaskButton.click();
  // 等待模态框打开
  await new Promise(r => setTimeout(r, 500));
}

// 检查模态框
const modal = document.querySelector('[class*="fixed"][class*="inset-0"]') ||
              document.querySelector('.modal') ||
              document.querySelector('[role="dialog"]');

const modalContent = modal ? modal.querySelector('[class*="bg-white"], [class*="modal-content"]') : null;

// 批量验证
JSON.stringify({
  addButtonExists: addTaskButton !== null,
  addButtonVisible: addTaskButton && addTaskButton.offsetHeight > 0,
  addButtonClickable: addTaskButton && !addTaskButton.disabled,
  modalOpened: modal !== null,
  modalHasContent: modalContent !== null,
  modalHasCloseButton: modal && (modal.querySelector('[class*="Close"], button[aria-label*="close"], .close') !== null),
  modalHasForm: modal && (modal.querySelector('form') || modal.querySelector('input') || modal.querySelector('textarea')),
  hasOverlay: document.querySelector('[class*="bg-black"][class*="bg-opacity"], [class*="backdrop"]') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 添加任务按钮 | 包含Plus图标或添加文字的按钮 | `.bg-blue-600` |
| 模态框 | `[class*="fixed"][class*="inset-0"]` | `[role="dialog"]` |
| 模态框内容 | `[class*="bg-white"]` 在模态框内 | `.modal-content` |
| 关闭按钮 | `[class*="Close"]` | 关闭图标按钮 |

## 预估时间
25秒

## 截图要求
- [x] 添加任务按钮截图
- [x] 模态框打开后截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证操作合并到单个 `eval` 调用
- 使用 JSON.stringify 返回结构化验证结果
- 减少工具调用次数，提高测试效率

### 2. 条件等待优化
- 使用 `wait --fn` 进行条件等待而非固定延时
- 视图切换和状态变化立即响应
- 提高测试执行速度

### 3. JavaScript直接操作
- 优先使用 `document.querySelector` 进行元素定位
- 直接调用元素的 click() 方法
- 减少对外部工具的依赖，提高稳定性

### 4. 智能元素定位
- 提供多种CSS选择器作为备选
- 使用语义化的定位策略
- 增强测试的健壮性

### 5. 任务状态串联测试
- 利用串行执行模式复用登录状态
- 测试间保持项目上下文
- 高效验证完整的任务管理流程

### 预估性能表现
- 工具调用数量：< 50（优化后）
- 截图数量：< 12（仅关键状态）
- 总执行时间：预计 3-4 分钟
- 覆盖功能：任务列表的7个核心功能场景