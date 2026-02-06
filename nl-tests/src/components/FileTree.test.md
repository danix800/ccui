# FileTree 组件测试脚本

## 组件概述
FileTree 是一个文件树组件，提供项目文件的层级浏览、搜索、多种视图模式切换功能。支持文件夹展开/收起、文件打开预览、搜索过滤等交互。组件具有三种视图模式：简单、紧凑、详细，可保存用户偏好设置。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间没有强依赖关系，但复用会话可以提高执行效率，减少登录和项目加载时间。

---

# 测试 1：组件初始渲染和基本结构

## 测试场景 (Gherkin)
```gherkin
Feature: 文件树组件基本渲染
  As a 开发者用户
  I want to 查看项目的文件树结构
  So that 我可以浏览和管理项目文件

Scenario: 文件树正确渲染项目文件
  Given 用户已登录并选择了一个项目
  When 文件树组件加载完成
  Then 应该显示项目的文件和文件夹结构
  And 应该显示搜索框和视图模式切换按钮
  And 默认应该是详细视图模式
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 使用测试账户登录（用户名: `${test_username}`，密码: `${test_password}`）
- 已选择一个包含文件的项目

## 测试步骤
1. 打开应用并登录
2. 选择一个测试项目
3. 等待文件树加载完成
4. 批量验证组件基本结构

## 预期结果
- 文件树容器可见且包含文件
- 搜索框存在且可交互
- 视图模式切换按钮存在
- 默认为详细视图模式

## 验证方式
**批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  hasFileTreeContainer: document.querySelector('[class*="file"]') !== null || document.querySelector('[class*="tree"]') !== null,
  hasSearchBox: document.querySelector('input[placeholder*="search" i], input[placeholder*="搜索" i]') !== null,
  hasViewModeButtons: document.querySelectorAll('button[title*="View" i], button[title*="视图" i]').length >= 2,
  hasFiles: document.querySelectorAll('[class*="folder"], [class*="file"], svg[class*="lucide"]').length > 0,
  isVisible: document.querySelector('input').offsetHeight > 0
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|----------|-----------|---------|
| 搜索框 | 文件搜索输入框 | `input[placeholder*="search" i]` | `input[type="text"]` |
| 视图切换按钮 | 简单视图切换按钮 | `button[title*="simple" i]` | `button svg[class*="list"]` |
| 文件项 | 文件或文件夹项目 | `button[class*="justify-start"]` | `div[role="button"]` |

## 预估时间
30秒

## 截图要求
- [x] 测试开始前截图（初始状态）
- [x] 失败时必须截图

---

# 测试 2：搜索功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 文件搜索功能
  As a 开发者用户
  I want to 在文件树中搜索特定文件
  So that 我可以快速找到需要的文件

Scenario: 搜索过滤文件列表
  Given 文件树已加载完成
  When 我在搜索框中输入文件名关键词
  Then 文件列表应该根据关键词进行过滤
  And 匹配的父文件夹应该自动展开
```

## 前置条件
- 依赖「测试 1」执行完成

## 测试步骤
1. 在搜索框中输入测试关键词
2. 等待搜索结果更新
3. 验证搜索过滤效果
4. 清空搜索内容验证重置

## 预期结果
- 搜索时文件列表正确过滤
- 包含匹配项的文件夹自动展开
- 清空搜索时恢复原始文件列表

## 验证方式
**批量验证优化 + 条件等待**：
```javascript
// 输入搜索关键词
const searchInput = document.querySelector('input[type="text"]');
searchInput.focus();
searchInput.value = 'test';
searchInput.dispatchEvent(new Event('input', { bubbles: true }));

// 条件等待搜索结果更新
wait --fn 'document.querySelectorAll("button[class*=\"justify-start\"]").length < 20 || document.querySelector("input").value === "test"'

// 批量验证搜索效果
JSON.stringify({
  searchValueSet: document.querySelector('input[type="text"]').value === 'test',
  hasResults: document.querySelectorAll('button[class*="justify-start"]').length > 0,
  hasExpandedFolders: document.querySelectorAll('svg[class*="folder-open"], svg[class*="FolderOpen"]').length > 0,
  hasClearButton: document.querySelector('button[class*="absolute"][class*="right"]') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：视图模式切换测试

## 测试场景 (Gherkin)
```gherkin
Feature: 视图模式切换
  As a 开发者用户
  I want to 在不同的视图模式间切换
  So that 我可以选择最适合的文件显示方式

Scenario: 切换到简单视图模式
  Given 当前为详细视图模式
  When 我点击简单视图按钮
  Then 文件列表应该切换到简单视图
  And 视图偏好应该保存到本地存储
```

## 前置条件
- 依赖「测试 2」执行完成
- 清空搜索框内容

## 测试步骤
1. 清空搜索框
2. 点击简单视图按钮
3. 验证视图切换效果
4. 验证本地存储保存

## 预期结果
- 视图成功切换到简单模式
- 简单视图按钮变为激活状态
- 视图偏好保存到localStorage

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
// 清空搜索框
const searchInput = document.querySelector('input[type="text"]');
if (searchInput.value) {
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
}

// 点击简单视图按钮
const simpleViewBtn = document.querySelector('button svg[class*="List"]')?.closest('button') ||
                     document.querySelector('button[title*="simple" i]');
if (simpleViewBtn) simpleViewBtn.click();

// 条件等待视图切换
wait --fn 'localStorage.getItem("file-tree-view-mode") === "simple"'

// 批量验证
JSON.stringify({
  localStorageSet: localStorage.getItem('file-tree-view-mode') === 'simple',
  layoutChanged: !document.querySelector('.grid.grid-cols-12'),
  hasFileItems: document.querySelectorAll('button[class*="justify-start"]').length > 0
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：文件夹展开收起功能

## 测试场景 (Gherkin)
```gherkin
Feature: 文件夹展开收起
  As a 开发者用户
  I want to 展开和收起文件夹
  So that 我可以查看文件夹内的文件或隐藏不需要的内容

Scenario: 展开文件夹查看内容
  Given 存在未展开的文件夹
  When 我点击文件夹
  Then 文件夹应该展开显示内部文件
  And 文件夹图标应该变为展开状态
```

## 前置条件
- 依赖「测试 3」执行完成
- 文件树中存在可展开的文件夹

## 测试步骤
1. 找到第一个未展开的文件夹
2. 点击文件夹进行展开
3. 验证展开状态和内容
4. 再次点击进行收起测试

## 预期结果
- 文件夹成功展开显示子文件
- 文件夹图标从闭合变为打开状态
- 再次点击可以收起文件夹

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
// 查找第一个文件夹（包含Folder图标的按钮）
const folderButtons = Array.from(document.querySelectorAll('button')).filter(btn =>
  btn.querySelector('svg[class*="folder"], svg[class*="Folder"]') &&
  !btn.querySelector('svg[class*="folder-open"], svg[class*="FolderOpen"]')
);

let testResult = { foundFolder: false, expanded: false, collapsed: false };

if (folderButtons.length > 0) {
  const folderBtn = folderButtons[0];
  testResult.foundFolder = true;

  // 点击展开文件夹
  folderBtn.click();

  // 等待展开完成
  await new Promise(r => setTimeout(r, 300));

  // 检查是否展开
  const isExpanded = folderBtn.querySelector('svg[class*="folder-open"], svg[class*="FolderOpen"]') !== null;
  testResult.expanded = isExpanded;

  if (isExpanded) {
    // 再次点击收起
    folderBtn.click();
    await new Promise(r => setTimeout(r, 300));
    testResult.collapsed = !folderBtn.querySelector('svg[class*="folder-open"], svg[class*="FolderOpen"]');
  }
}

JSON.stringify({
  foundFolder: testResult.foundFolder,
  canExpand: testResult.expanded,
  canCollapse: testResult.collapsed,
  hasFolderIcons: document.querySelectorAll('svg[class*="folder"], svg[class*="Folder"]').length > 0
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：文件类型图标显示（负向测试）

## 测试场景 (Gherkin)
```gherkin
Feature: 文件类型识别和图标显示
  As a 开发者用户
  I want to 通过图标识别不同类型的文件
  So that 我可以快速区分文件类型

Scenario: 不同文件类型显示相应图标
  Given 项目包含不同类型的文件
  When 文件树渲染完成
  Then 应该根据文件扩展名显示相应的图标
  And 文件夹应该显示文件夹图标
```

## 前置条件
- 依赖「测试 4」执行完成

## 测试步骤
1. 检查文件树中的各种文件类型
2. 验证图标类型和样式正确性
3. 验证图标颜色区分

## 预期结果
- 代码文件显示代码图标（绿色）
- 文档文件显示文档图标（蓝色）
- 文件夹显示文件夹图标
- 图标与文件类型匹配

## 验证方式
**批量验证优化**：
```javascript
JSON.stringify({
  hasFolderIcons: document.querySelectorAll('svg[class*="folder"], svg[class*="Folder"]').length > 0,
  hasCodeIcons: document.querySelectorAll('svg[class*="file-code"], svg[class*="FileCode"]').length > 0,
  hasDocIcons: document.querySelectorAll('svg[class*="file-text"], svg[class*="FileText"]').length > 0,
  hasGenericFileIcons: document.querySelectorAll('svg[class*="file"]:not([class*="code"]):not([class*="text"])').length > 0,
  hasColoredIcons: document.querySelectorAll('svg[class*="text-green"], svg[class*="text-blue"], svg[class*="text-purple"]').length > 0,
  totalIcons: document.querySelectorAll('svg[class*="lucide"]').length
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

---

## 视觉回归检查点
| 节点 | 基线文件 | 阈值 | 说明 |
|------|----------|------|------|
| 初始加载状态 | `initial-load.png` | 0.05 | 文件树默认详细视图 |
| 搜索过滤状态 | `search-filtered.png` | 0.05 | 搜索"test"后的过滤结果 |
| 简单视图模式 | `simple-view.png` | 0.05 | 简单视图模式布局 |
| 文件夹展开状态 | `folder-expanded.png` | 0.05 | 文件夹展开后的层级结构 |

## 优化策略应用总结

### 1. 批量验证策略
- 所有状态验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 等待搜索结果更新
- 等待视图切换完成而非固定延时

### 3. JavaScript直接操作
- 优先使用稳定的DOM选择器和JavaScript操作
- 减少对agent-browser引用失效的依赖

### 4. 最小化截图
- 每个测试最多1张截图（失败时）
- 只在关键状态变化时截图

### 预估性能
- 工具调用数量：预计 < 25次
- 截图数量：预计 < 6张
- 总执行时间：预计 2-3分钟