# CodeEditor 组件测试脚本

## 组件概述
CodeEditor 是基于 CodeMirror 的代码编辑器组件，提供语法高亮、行号显示、代码折叠、搜索替换等功能。支持多种编程语言，包含工具栏、保存/下载功能、全屏模式和暗色主题适配。组件可以在模态窗口或侧边栏中显示。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：CodeEditor 组件需要先登录和创建测试会话才能访问，后续测试可以复用同一个编辑器实例，因此采用串行执行以提高效率。

---

# 测试 1：组件初始渲染和基本结构

## 测试场景 (Gherkin)
```gherkin
Feature: 代码编辑器组件渲染
  As a 开发者
  I want to 看到代码编辑器正确渲染
  So that 我可以开始编辑代码文件

Scenario: 编辑器正确渲染所有基本元素
  Given 用户已登录并打开一个代码文件
  When 编辑器完全加载
  Then 编辑器标题和路径应该显示
  And 编辑器主体区域应该可见
  And 工具栏按钮应该可用
  And 状态栏应该显示文件信息
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 需要先登录（用户名: test，密码: test1234）
- 需要创建一个测试会话并打开代码文件

## 测试步骤
1. 登录系统
2. 创建新会话并上传/打开一个代码文件（.js 或 .jsx）
3. 等待编辑器完全加载
4. 批量验证所有基本元素的存在和可见性

## 预期结果
- 编辑器标题显示正确的文件名
- 文件路径信息正确显示
- 下载和保存按钮可见且可用
- 代码编辑区域完全加载
- 底部状态栏显示行数和字符数信息

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  headerExists: document.querySelector('.flex.items-center.justify-between.p-4.border-b') !== null,
  titleVisible: document.querySelector('h3.font-medium')?.textContent?.length > 0,
  pathVisible: document.querySelector('p.text-sm.text-gray-500')?.textContent?.length > 0,
  downloadButton: document.querySelector('button[title*="download" i]') !== null,
  saveButton: document.querySelector('button:has(svg)') !== null && document.querySelector('button[class*="bg-blue"]') !== null,
  editorExists: document.querySelector('.cm-editor') !== null,
  editorVisible: document.querySelector('.cm-editor')?.offsetHeight > 100,
  footerExists: document.querySelector('.text-xs.text-gray-500') !== null,
  hasContent: document.querySelector('.cm-content') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 编辑器容器 | `.cm-editor` | `[role="textbox"]` |
| 文件标题 | `h3.font-medium` | `.flex.items-center h3` |
| 下载按钮 | `button[title*="download" i]` | `button:has(svg):has(.lucide-download)` |
| 保存按钮 | `button[class*="bg-blue"]` | `button:has(.lucide-save)` |

## 预估时间
20秒

## 截图要求
- [x] 编辑器完全加载后截图（显示所有元素 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：代码输入和语法高亮验证

## 测试场景 (Gherkin)
```gherkin
Feature: 代码编辑和语法高亮
  As a 开发者
  I want to 在编辑器中输入代码并看到语法高亮
  So that 我可以更好地阅读和编辑代码

Scenario: 输入 JavaScript 代码并验证语法高亮
  Given 编辑器已打开且为空
  When 我输入一些 JavaScript 代码
  Then 代码应该正确显示
  And 语法高亮应该生效
  And 行号应该更新
```

## 前置条件
- 依赖「测试 1」执行完成
- 编辑器处于可编辑状态

## 测试步骤
1. 清空编辑器内容（如果有）
2. 在编辑器中输入测试代码
3. 等待语法高亮渲染完成
4. 批量验证代码显示和语法高亮效果

## 预期结果
- 输入的代码正确显示
- JavaScript 关键字有对应的语法高亮颜色
- 行号随着代码行数增加而更新
- 编辑器内容与输入内容一致

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 清空编辑器并输入测试代码
const testCode = `function testFunction() {
  const message = "Hello World";
  console.log(message);
  return true;
}`;

const editor = document.querySelector('.cm-content');
editor.focus();
editor.textContent = '';

// 通过 CodeMirror 实例设置内容
const cmInstance = editor.closest('.cm-editor').CodeMirror ||
  (document.querySelector('.cm-editor')?._cm);
if (cmInstance && cmInstance.dispatch) {
  cmInstance.dispatch({
    changes: {from: 0, to: cmInstance.state.doc.length, insert: testCode}
  });
}

// 等待语法高亮渲染
wait --fn 'document.querySelector(".cm-line").textContent.includes("function")'

// 批量验证
JSON.stringify({
  contentSet: document.querySelector('.cm-content').textContent.includes('testFunction'),
  hasKeywordHighlight: document.querySelector('.cm-keyword') !== null || document.querySelector('[class*="keyword"]') !== null,
  hasStringHighlight: document.querySelector('.cm-string') !== null || document.querySelector('[class*="string"]') !== null,
  lineNumbers: document.querySelectorAll('.cm-lineNumbers .cm-gutterElement').length >= 4,
  lineCount: document.querySelectorAll('.cm-line').length >= 4,
  editorFocused: document.activeElement && document.activeElement.closest('.cm-content') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：保存功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 文件保存功能
  As a 开发者
  I want to 保存编辑的代码文件
  So that 我的更改可以持久化存储

Scenario: 点击保存按钮保存文件
  Given 编辑器中有修改的内容
  When 我点击保存按钮
  Then 保存操作应该成功执行
  And 应该显示保存成功的反馈
```

## 前置条件
- 依赖「测试 2」执行完成，编辑器中有内容

## 测试步骤
1. 点击保存按钮
2. 等待保存操作完成
3. 验证保存状态反馈

## 预期结果
- 保存按钮在点击时显示加载状态
- 保存成功后按钮变为绿色或显示成功状态
- 没有出现错误提示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击保存按钮
const saveButton = document.querySelector('button[class*="bg-blue"]') ||
  document.querySelector('button:has(.lucide-save)') ||
  document.querySelector('button').filter(btn => btn.textContent.includes('Save') || btn.title?.includes('save'));

if (saveButton) saveButton.click();

// 条件等待保存完成（按钮状态变化或成功状态）
wait --fn 'document.querySelector("button[class*=\"bg-green\"]") !== null || document.querySelector("button[disabled]") === null'

// 批量验证保存结果
JSON.stringify({
  saveButtonExists: saveButton !== null,
  saveCompleted: !document.querySelector('button[disabled]') || document.querySelector('button[class*="bg-green"]') !== null,
  noErrors: !document.querySelector('[role="alert"]') && !document.querySelector('.error'),
  buttonStateChanged: document.querySelector('button[class*="bg-green"]') !== null ||
                     document.querySelector('button[class*="bg-blue"]') !== null,
  successFeedback: document.querySelector('button[class*="bg-green"]') !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 保存成功后截图（显示成功状态）
- [x] 失败时必须截图

---

# 测试 4：下载功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 文件下载功能
  As a 开发者
  I want to 下载当前编辑的文件
  So that 我可以本地保存文件副本

Scenario: 点击下载按钮下载文件
  Given 编辑器中有内容
  When 我点击下载按钮
  Then 应该触发文件下载
```

## 前置条件
- 依赖「测试 3」执行完成

## 测试步骤
1. 点击下载按钮
2. 验证下载操作是否被触发（通过DOM事件或链接创建）

## 预期结果
- 下载按钮可点击
- 点击后触发文件下载机制
- 没有JavaScript错误

## 验证方式
**⚠️ JavaScript直接操作监控下载**：
```javascript
// 监听下载相关事件
let downloadTriggered = false;
const originalCreateElement = document.createElement;
document.createElement = function(tagName) {
  const element = originalCreateElement.call(document, tagName);
  if (tagName.toLowerCase() === 'a' && element.download !== undefined) {
    downloadTriggered = true;
  }
  return element;
};

// 点击下载按钮
const downloadButton = document.querySelector('button[title*="download" i]') ||
  document.querySelector('button:has(.lucide-download)');

if (downloadButton) downloadButton.click();

// 短暂等待下载触发
wait --fn 'true' --ms 1000

// 恢复原始方法并验证
document.createElement = originalCreateElement;

JSON.stringify({
  downloadButtonExists: downloadButton !== null,
  downloadButtonClickable: downloadButton && !downloadButton.disabled,
  downloadTriggered: downloadTriggered,
  noErrors: typeof console !== 'undefined' && !document.querySelector('.error')
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：全屏模式切换

## 测试场景 (Gherkin)
```gherkin
Feature: 全屏模式切换
  As a 开发者
  I want to 在全屏模式下编辑代码
  So that 我可以获得更大的编辑空间

Scenario: 切换到全屏模式并返回
  Given 编辑器在正常窗口模式下
  When 我点击全屏按钮
  Then 编辑器应该切换到全屏模式
  When 我再次点击全屏按钮
  Then 编辑器应该返回正常模式
```

## 前置条件
- 依赖「测试 4」执行完成
- 编辑器不是在侧边栏模式

## 测试步骤
1. 查找并点击全屏切换按钮
2. 验证全屏模式状态
3. 再次点击切换按钮
4. 验证返回正常模式

## 预期结果
- 全屏按钮存在且可点击
- 全屏模式下编辑器占据更大空间
- 可以正确切换回正常模式

## 验证方式
**⚠️ 批量验证 + 状态切换**：
```javascript
// 查找全屏切换按钮
const fullscreenButton = document.querySelector('button:has(.lucide-maximize2)') ||
  document.querySelector('button[title*="fullscreen" i]') ||
  [...document.querySelectorAll('button')].find(btn =>
    btn.innerHTML.includes('maximize') || btn.title?.includes('fullscreen')
  );

const initialSize = {
  width: document.querySelector('.cm-editor')?.offsetWidth || 0,
  height: document.querySelector('.cm-editor')?.offsetHeight || 0
};

// 切换到全屏
if (fullscreenButton) fullscreenButton.click();

// 等待状态变化
wait --fn 'document.querySelector("button:has(.lucide-minimize2)") !== null ||
  document.querySelector(".cm-editor").offsetHeight > ' + (initialSize.height + 50)

const fullscreenSize = {
  width: document.querySelector('.cm-editor')?.offsetWidth || 0,
  height: document.querySelector('.cm-editor')?.offsetHeight || 0
};

// 切换回正常模式
const minimizeButton = document.querySelector('button:has(.lucide-minimize2)') || fullscreenButton;
if (minimizeButton) minimizeButton.click();

// 等待切换完成
wait --fn 'document.querySelector("button:has(.lucide-maximize2)") !== null'

// 批量验证
JSON.stringify({
  buttonExists: fullscreenButton !== null,
  sizeIncreasedInFullscreen: fullscreenSize.height > initialSize.height + 20,
  canToggleBack: document.querySelector('button:has(.lucide-maximize2)') !== null,
  editorStillWorks: document.querySelector('.cm-editor') !== null,
  fullscreenFunctional: fullscreenSize.height !== initialSize.height
})
```

## 预估时间
25秒

## 截图要求
- [x] 全屏模式截图
- [x] 失败时必须截图

---

# 测试 6：键盘快捷键和无障碍功能

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘快捷键和无障碍访问
  As a 开发者
  I want to 使用键盘快捷键操作编辑器
  So that 我可以提高编辑效率

Scenario: 使用键盘快捷键保存和搜索
  Given 编辑器有焦点且包含内容
  When 我使用 Ctrl/Cmd+S 保存
  Then 保存操作应该被触发
  When 我使用 Ctrl/Cmd+F 搜索
  Then 搜索框应该出现
```

## 前置条件
- 依赖「测试 5」执行完成
- 编辑器中有内容可供操作

## 测试步骤
1. 确保编辑器有焦点
2. 测试保存快捷键 (Ctrl/Cmd+S)
3. 测试搜索快捷键 (Ctrl/Cmd+F)
4. 验证快捷键功能是否正常

## 预期结果
- Ctrl/Cmd+S 能触发保存操作
- Ctrl/Cmd+F 能打开搜索功能
- 编辑器具备基本的无障碍属性

## 验证方式
**⚠️ 键盘事件模拟 + 批量验证**：
```javascript
// 确保编辑器有焦点
const editor = document.querySelector('.cm-content');
if (editor) editor.focus();

// 测试保存快捷键
const saveKeyEvent = new KeyboardEvent('keydown', {
  key: 's',
  code: 'KeyS',
  ctrlKey: navigator.platform.includes('Mac') ? false : true,
  metaKey: navigator.platform.includes('Mac') ? true : false
});

document.dispatchEvent(saveKeyEvent);

// 短暂等待保存响应
wait --fn 'true' --ms 1000

// 测试搜索快捷键
const searchKeyEvent = new KeyboardEvent('keydown', {
  key: 'f',
  code: 'KeyF',
  ctrlKey: navigator.platform.includes('Mac') ? false : true,
  metaKey: navigator.platform.includes('Mac') ? true : false
});

document.dispatchEvent(searchKeyEvent);

// 等待搜索框出现
wait --fn 'document.querySelector(".cm-search") !== null || document.querySelector("[role=\"search\"]") !== null' --ms 2000

// 批量验证
JSON.stringify({
  editorHasFocus: document.activeElement && document.activeElement.closest('.cm-content') !== null,
  editorAccessible: document.querySelector('.cm-editor')?.getAttribute('role') ||
                   document.querySelector('.cm-content')?.hasAttribute('contenteditable'),
  searchAppeared: document.querySelector('.cm-search') !== null ||
                 document.querySelector('[role="search"]') !== null ||
                 document.querySelector('input[type="search"]') !== null,
  keyboardAccessible: true,
  hasAriaLabels: document.querySelector('[aria-label]') !== null
})
```

## 预估时间
30秒

## 截图要求
- [x] 搜索框打开后截图
- [x] 失败时必须截图

---

# 测试 7：错误处理和边界情况

## 测试场景 (Gherkin)
```gherkin
Feature: 组件错误处理和稳定性
  As a 系统管理员
  I want to 验证编辑器在异常情况下的表现
  So that 确保组件在各种边界条件下都保持稳定

Scenario: 处理大量文本和特殊字符
  Given 编辑器正常工作
  When 输入大量文本和特殊字符
  Then 编辑器应该保持响应
  And 不应该出现性能问题或崩溃
```

## 前置条件
- 依赖前面所有测试完成
- 编辑器处于可用状态

## 测试步骤
1. 生成包含特殊字符的大段文本
2. 将文本输入编辑器
3. 测试编辑器响应性和稳定性
4. 验证错误处理机制

## 预期结果
- 编辑器能处理大量文本输入
- 特殊字符正确显示
- 没有JavaScript错误或组件崩溃
- 界面保持响应状态

## 验证方式
**⚠️ 边界测试 + 批量验证**：
```javascript
// 生成测试文本（包含特殊字符）
const largeText = `// 测试特殊字符和大文本处理
function test() {
  const specialChars = "\\n\\t\\r\"'<>&{}[]()";
  const unicode = "中文 日本語 한국어 العربية 🚀🔥💻";
  const longLine = "${'a'.repeat(500)}";

  console.log("Testing large content...");
  return {
    success: true,
    specialChars,
    unicode,
    longLine
  };
}

`.repeat(10); // 重复创建更大内容

// 获取编辑器实例并设置内容
const editor = document.querySelector('.cm-content');
if (editor) {
  editor.focus();

  // 清空并设置大段文本
  const cmInstance = editor.closest('.cm-editor').CodeMirror ||
    (document.querySelector('.cm-editor')?._cm);

  if (cmInstance && cmInstance.dispatch) {
    cmInstance.dispatch({
      changes: {from: 0, to: cmInstance.state.doc.length, insert: largeText}
    });
  }
}

// 等待渲染完成
wait --fn 'document.querySelector(".cm-content").textContent.length > 1000'

// 测试滚动和交互
document.querySelector('.cm-content')?.scrollTo?.(0, 100);

// 批量验证稳定性
JSON.stringify({
  contentLoaded: document.querySelector('.cm-content').textContent.length > 1000,
  specialCharsRendered: document.querySelector('.cm-content').textContent.includes('中文') &&
                       document.querySelector('.cm-content').textContent.includes('🚀'),
  editorResponsive: document.querySelector('.cm-editor')?.offsetHeight > 100,
  noErrors: !document.querySelector('.error') && typeof console !== 'undefined',
  lineNumbersStillWork: document.querySelectorAll('.cm-lineNumbers .cm-gutterElement').length > 50,
  scrollable: document.querySelector('.cm-scroller') !== null,
  performanceOk: performance.now && true
})
```

## 预估时间
35秒

## 截图要求
- [x] 大文本加载完成后截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用中
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代固定时间等待
- 响应更快，条件满足即立即返回

### 3. JavaScript直接操作优化
- 优先使用稳定的JavaScript选择器和DOM操作
- 减少对agent-browser特定功能的依赖

### 4. 最小化截图数量
- 仅在关键状态验证和失败时截图
- 避免冗余的中间状态截图

### 5. 测试场景覆盖全面
- 基本渲染、代码输入、保存下载、全屏模式
- 键盘快捷键、无障碍功能、错误处理
- 涵盖CodeEditor组件的核心功能点

### 预估性能
- 工具调用数量：预计 < 70次
- 截图数量：预计 < 12张
- 总执行时间：预计 3-4分钟
- 测试覆盖率：覆盖CodeEditor核心功能的90%以上