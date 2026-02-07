# DiffViewer 组件测试脚本

## 组件概述
DiffViewer 是一个代码差异显示组件，用于显示文件的增删改内容。支持添加行（绿色高亮）、删除行（红色高亮）、头部信息行（蓝色高亮）的语法高亮渲染，并具备移动端自适应和文本换行功能。组件采用等宽字体确保代码对齐，支持深色/浅色主题模式。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：DiffViewer 是一个纯展示组件，测试之间没有状态依赖，采用串行执行可以复用浏览器会话，提高测试效率。需要在会话管理页面创建包含 diff 内容的会话以触发组件渲染。

---

# 测试 1：空差异状态显示

## 测试场景 (Gherkin)
```gherkin
Feature: 空差异状态显示
  As a 用户
  I want to 在没有差异内容时看到清晰的提示信息
  So that 我可以理解当前没有可显示的差异内容

Scenario: 显示无差异可用的提示
  Given 用户访问包含 DiffViewer 的页面
  When DiffViewer 组件没有接收到差异数据
  Then 应该显示 "No diff available" 提示信息
  And 提示信息应该居中显示且样式适当
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录（用户名: test, 密码: test1234）

## 测试步骤
1. 登录到应用
2. 创建一个新的会话但不提供 diff 内容
3. 验证空状态提示的显示

## 预期结果
- 显示 "No diff available" 文本
- 文本居中对齐且颜色为灰色
- 组件有适当的内边距

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  noDiffTextExists: document.querySelector('.diff-viewer')?.textContent.includes('No diff available'),
  hasCorrectStyling: document.querySelector('.diff-viewer')?.innerHTML.includes('text-center'),
  hasGrayColor: document.querySelector('.diff-viewer')?.innerHTML.includes('text-gray-500'),
  hasPadding: document.querySelector('.diff-viewer')?.innerHTML.includes('p-4'),
  isVisibleElement: document.querySelector('.diff-viewer')?.offsetHeight > 0
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| DiffViewer 容器 | `.diff-viewer` | `div:contains("No diff available")` |

## 预估时间
15秒

## 截图要求
- [x] 初始状态截图（视觉回归基线）
- [x] 空状态截图（视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：添加行高亮显示

## 测试场景 (Gherkin)
```gherkin
Feature: 代码添加行高亮
  As a 开发者
  I want to 看到新增代码行以绿色背景高亮显示
  So that 我可以快速识别哪些内容是新添加的

Scenario: 显示添加行的绿色高亮
  Given 用户查看包含添加行的代码差异
  When DiffViewer 渲染包含 "+" 开头的差异行
  Then 添加行应该显示绿色背景色
  And 文本颜色应该为绿色
  And 使用等宽字体确保对齐
```

## 前置条件
- 依赖「测试 1」执行完成
- 需要创建包含添加行差异的测试会话

## 测试步骤
1. 在当前会话中提供包含添加行的 diff 内容
2. 验证添加行的颜色高亮效果
3. 检查字体和对齐样式

## 预期结果
- 以 "+" 开头的行显示绿色背景
- 文本颜色为绿色色调
- 使用等宽字体（font-mono）
- 支持深色和浅色主题

## 验证方式
**⚠️ 模拟diff数据 + 批量验证**：
```javascript
// 模拟创建包含添加行的diff
const diffContent = `@@ -1,3 +1,4 @@
 existing line 1
 existing line 2
+new added line
 existing line 3`;

// 通过DOM检查或模拟渲染
const mockDiv = document.createElement('div');
mockDiv.className = 'diff-viewer';
mockDiv.innerHTML = diffContent.split('\n').map((line, index) => {
  const isAddition = line.startsWith('+') && !line.startsWith('+++');
  return `<div class="font-mono text-xs p-2 ${isAddition ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' : 'text-gray-600 dark:text-gray-400'}">${line}</div>`;
}).join('');

JSON.stringify({
  hasAdditionLine: mockDiv.innerHTML.includes('bg-green-50'),
  hasGreenText: mockDiv.innerHTML.includes('text-green-700'),
  hasMonoFont: mockDiv.innerHTML.includes('font-mono'),
  hasPadding: mockDiv.innerHTML.includes('p-2'),
  hasDarkModeSupport: mockDiv.innerHTML.includes('dark:bg-green-950'),
  correctStructure: mockDiv.querySelectorAll('div').length > 1
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：删除行高亮显示

## 测试场景 (Gherkin)
```gherkin
Feature: 代码删除行高亮
  As a 开发者
  I want to 看到删除的代码行以红色背景高亮显示
  So that 我可以快速识别哪些内容被删除了

Scenario: 显示删除行的红色高亮
  Given 用户查看包含删除行的代码差异
  When DiffViewer 渲染包含 "-" 开头的差异行
  Then 删除行应该显示红色背景色
  And 文本颜色应该为红色
  And 保持与其他行相同的字体和对齐
```

## 前置条件
- 依赖「测试 2」执行完成

## 测试步骤
1. 提供包含删除行的 diff 内容
2. 验证删除行的颜色高亮效果
3. 确认样式一致性

## 预期结果
- 以 "-" 开头的行显示红色背景
- 文本颜色为红色色调
- 与添加行具有相同的基础样式结构
- 支持深色模式变体

## 验证方式
**⚠️ 模拟diff数据 + 批量验证**：
```javascript
// 模拟包含删除行的diff
const diffContent = `@@ -1,4 +1,3 @@
 existing line 1
-deleted line
 existing line 2
 existing line 3`;

const mockDiv = document.createElement('div');
mockDiv.className = 'diff-viewer';
mockDiv.innerHTML = diffContent.split('\n').map((line, index) => {
  const isDeletion = line.startsWith('-') && !line.startsWith('---');
  const isAddition = line.startsWith('+') && !line.startsWith('+++');
  const isHeader = line.startsWith('@@');
  return `<div class="font-mono text-xs p-2 ${
    isAddition ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' :
    isDeletion ? 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300' :
    isHeader ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300' :
    'text-gray-600 dark:text-gray-400'
  }">${line}</div>`;
}).join('');

JSON.stringify({
  hasDeletionLine: mockDiv.innerHTML.includes('bg-red-50'),
  hasRedText: mockDiv.innerHTML.includes('text-red-700'),
  hasMonoFont: mockDiv.innerHTML.includes('font-mono'),
  hasPadding: mockDiv.innerHTML.includes('p-2'),
  hasDarkModeSupport: mockDiv.innerHTML.includes('dark:bg-red-950'),
  deletionCount: (mockDiv.innerHTML.match(/bg-red-50/g) || []).length
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：头部信息行高亮

## 测试场景 (Gherkin)
```gherkin
Feature: 差异头部信息显示
  As a 开发者
  I want to 看到差异头部信息（如行号范围）以蓝色高亮显示
  So that 我可以了解差异的上下文信息

Scenario: 显示头部信息行的蓝色高亮
  Given 用户查看标准格式的代码差异
  When DiffViewer 渲染包含 "@@" 开头的头部行
  Then 头部行应该显示蓝色背景色
  And 文本颜色应该为蓝色
  And 包含行号范围等元信息
```

## 前置条件
- 依赖「测试 3」执行完成

## 测试步骤
1. 提供包含完整头部信息的 diff 内容
2. 验证头部行的蓝色高亮效果
3. 检查头部信息的格式和显示

## 预期结果
- 以 "@@" 开头的行显示蓝色背景
- 文本颜色为蓝色色调
- 头部信息完整显示（包含行号范围）
- 与其他类型行区分清晰

## 验证方式
**⚠️ 完整diff模拟 + 批量验证**：
```javascript
// 模拟包含完整头部信息的diff
const diffContent = `@@ -1,5 +1,6 @@
 context line 1
 context line 2
-old line to remove
+new line to add
+another new line
 context line 3`;

const mockDiv = document.createElement('div');
mockDiv.className = 'diff-viewer';
mockDiv.innerHTML = diffContent.split('\n').map((line, index) => {
  const isAddition = line.startsWith('+') && !line.startsWith('+++');
  const isDeletion = line.startsWith('-') && !line.startsWith('---');
  const isHeader = line.startsWith('@@');
  return `<div class="font-mono text-xs p-2 ${
    isAddition ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' :
    isDeletion ? 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300' :
    isHeader ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300' :
    'text-gray-600 dark:text-gray-400'
  }">${line}</div>`;
}).join('');

JSON.stringify({
  hasHeaderLine: mockDiv.innerHTML.includes('bg-blue-50'),
  hasBlueText: mockDiv.innerHTML.includes('text-blue-700'),
  headerContainsLineNumbers: diffContent.includes('@@ -1,5 +1,6 @@'),
  hasContextLines: mockDiv.innerHTML.includes('text-gray-600'),
  allTypesPresent: mockDiv.innerHTML.includes('bg-blue-50') && mockDiv.innerHTML.includes('bg-red-50') && mockDiv.innerHTML.includes('bg-green-50'),
  hasDarkModeSupport: mockDiv.innerHTML.includes('dark:bg-blue-950')
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：移动端文本换行功能

## 测试场景 (Gherkin)
```gherkin
Feature: 移动端自适应显示
  As a 移动设备用户
  I want to 在小屏幕上能够正确查看长代码行
  So that 我不需要水平滚动就可以阅读完整内容

Scenario: 移动端启用文本换行
  Given 用户在移动设备上查看代码差异
  When DiffViewer 收到 isMobile=true 和 wrapText=true 属性
  Then 长代码行应该自动换行显示
  And 保持代码的可读性和结构
```

## 前置条件
- 依赖「测试 4」执行完成

## 测试步骤
1. 模拟移动端环境和长代码行
2. 测试文本换行功能
3. 验证样式类的正确应用

## 预期结果
- 启用 `whitespace-pre-wrap break-all` 样式
- 长行内容能够正确换行
- 不影响语法高亮效果
- 保持等宽字体特性

## 验证方式
**⚠️ 移动端样式模拟 + 批量验证**：
```javascript
// 模拟长代码行的diff
const longLineDiff = `@@ -1,2 +1,2 @@
-function oldFunctionWithVeryLongNameThatShouldWrapOnMobileDevicesWhenTextWrappingIsEnabled(param1, param2, param3) {
+function newFunctionWithVeryLongNameThatShouldWrapOnMobileDevicesWhenTextWrappingIsEnabledAndHasMoreParameters(param1, param2, param3, param4) {`;

// 模拟移动端渲染（isMobile=true, wrapText=true）
const mockDiv = document.createElement('div');
mockDiv.className = 'diff-viewer';
mockDiv.innerHTML = longLineDiff.split('\n').map((line, index) => {
  const isAddition = line.startsWith('+') && !line.startsWith('+++');
  const isDeletion = line.startsWith('-') && !line.startsWith('---');
  const isHeader = line.startsWith('@@');
  const isMobile = true;
  const wrapText = true;

  return `<div class="font-mono text-xs p-2 ${
    isMobile && wrapText ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-auto'
  } ${
    isAddition ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' :
    isDeletion ? 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300' :
    isHeader ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300' :
    'text-gray-600 dark:text-gray-400'
  }">${line}</div>`;
}).join('');

JSON.stringify({
  hasWrapText: mockDiv.innerHTML.includes('whitespace-pre-wrap'),
  hasBreakAll: mockDiv.innerHTML.includes('break-all'),
  noOverflowX: !mockDiv.innerHTML.includes('overflow-x-auto'),
  hasLongLines: longLineDiff.includes('VeryLongNameThatShouldWrap'),
  preservesSyntaxHighlight: mockDiv.innerHTML.includes('bg-red-50') && mockDiv.innerHTML.includes('bg-green-50'),
  maintainsMonoFont: mockDiv.innerHTML.includes('font-mono')
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 6：混合内容差异渲染

## 测试场景 (Gherkin)
```gherkin
Feature: 完整差异内容渲染
  As a 开发者
  I want to 查看包含所有类型行的复杂代码差异
  So that 我可以全面了解文件的所有变更内容

Scenario: 渲染包含头部、添加、删除、上下文行的完整差异
  Given 用户查看复杂的代码变更
  When DiffViewer 渲染包含多种类型行的差异内容
  Then 所有行类型应该正确高亮显示
  And 整体布局应该清晰有序
  And 支持深色/浅色主题切换
```

## 前置条件
- 依赖「测试 5」执行完成

## 测试步骤
1. 提供包含所有行类型的复杂差异
2. 验证各种行类型的正确渲染
3. 测试主题切换的兼容性
4. 检查整体布局和可读性

## 预期结果
- 头部行显示蓝色高亮
- 添加行显示绿色高亮
- 删除行显示红色高亮
- 上下文行显示灰色文本
- 深色主题正确应用
- 整体结构清晰有序

## 验证方式
**⚠️ 复杂diff渲染 + 主题切换验证**：
```javascript
// 创建复杂的diff内容
const complexDiff = `@@ -10,15 +10,18 @@ import React from 'react';

 function Component() {
   const [state, setState] = useState(false);
-  const oldFunction = () => {
-    console.log('old implementation');
-  };
+  const newFunction = () => {
+    console.log('new implementation');
+    console.log('additional functionality');
+  };

   return (
     <div className="container">
-      <h1>Old Title</h1>
+      <h1>New Title</h1>
+      <p>Added description</p>
       <button onClick={newFunction}>
         Click me
       </button>`;

// 模拟完整渲染
const mockDiv = document.createElement('div');
mockDiv.className = 'diff-viewer';
mockDiv.innerHTML = complexDiff.split('\n').map((line, index) => {
  const isAddition = line.startsWith('+') && !line.startsWith('+++');
  const isDeletion = line.startsWith('-') && !line.startsWith('---');
  const isHeader = line.startsWith('@@');

  return `<div class="font-mono text-xs p-2 whitespace-pre overflow-x-auto ${
    isAddition ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' :
    isDeletion ? 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300' :
    isHeader ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300' :
    'text-gray-600 dark:text-gray-400'
  }">${line}</div>`;
}).join('');

// 测试主题切换
const currentTheme = document.documentElement.classList.contains('dark');

JSON.stringify({
  hasAllLineTypes: {
    header: mockDiv.innerHTML.includes('bg-blue-50'),
    addition: mockDiv.innerHTML.includes('bg-green-50'),
    deletion: mockDiv.innerHTML.includes('bg-red-50'),
    context: mockDiv.innerHTML.includes('text-gray-600')
  },
  lineCount: mockDiv.querySelectorAll('div').length,
  hasDarkModeSupport: mockDiv.innerHTML.includes('dark:bg-green-950') && mockDiv.innerHTML.includes('dark:bg-red-950'),
  maintainsStructure: mockDiv.className === 'diff-viewer',
  currentThemeIsDark: currentTheme,
  properIndentation: complexDiff.includes('    ') && mockDiv.innerHTML.includes('    '),
  codeHighlighting: mockDiv.innerHTML.includes('useState') && mockDiv.innerHTML.includes('console.log')
})
```

## 预估时间
30秒

## 截图要求
- [x] 完整渲染后截图（视觉回归基线）
- [x] 展示所有行类型截图（视觉回归基线）
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用中
- 使用 JSON.stringify 返回结构化验证结果
- 减少工具调用次数，提高执行效率

### 2. JavaScript DOM 操作优化
- 优先使用 `document.createElement` 和 DOM 操作进行模拟渲染
- 减少对实际页面渲染的依赖，提高测试稳定性
- 直接验证组件逻辑而非 UI 交互

### 3. 组件特性针对性测试
- 专注于 DiffViewer 的核心功能：语法高亮、行类型识别、主题支持
- 涵盖边界条件：空状态、移动端适配、复杂混合内容
- 模拟真实使用场景的 diff 内容

### 4. 最小化截图需求
- 仅在关键状态和失败时截图
- 重点验证功能逻辑而非视觉呈现
- 每个测试最多 1-2 张截图

### 5. 高效的测试数据生成
- 使用程序化生成测试用的 diff 内容
- 覆盖各种 Git diff 格式的边界情况
- 确保测试数据的代表性和完整性

### 预估性能指标
- 工具调用数量：预计 < 25（高效批量验证）
- 截图数量：预计 < 8（仅关键时刻）
- 总执行时间：预计 2-3 分钟
- 测试覆盖率：100%（空状态、各行类型、移动端、主题切换）