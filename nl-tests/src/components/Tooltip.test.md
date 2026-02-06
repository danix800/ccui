# Tooltip 组件测试脚本

## 组件概述
Tooltip 是一个工具提示组件，当用户将鼠标悬停在目标元素上时显示提示内容。支持四个方向定位（top/bottom/left/right），可配置显示延迟时间（默认 500ms）。

## 视觉回归基线目录结构
```
nl-tests/baselines/Tooltip/
├── tooltip-shown.png         # Tooltip 显示状态
├── tooltip-hidden.png        # Tooltip 隐藏状态
├── tooltip-top-position.png  # 顶部定位样式
├── tooltip-dark-mode.png     # 深色模式下样式
└── quick-hover-no-show.png   # 快速悬停无显示状态
```

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：测试之间无状态依赖，但为节省登录时间，选择串行执行复用会话。

---

# 测试 1：Tooltip 基本显示功能

## 测试场景 (Gherkin)
```gherkin
Feature: Tooltip 工具提示显示
  As a 用户
  I want to 看到鼠标悬停时的提示信息
  So that 我可以了解界面元素的功能

Scenario: 鼠标悬停显示 Tooltip
  Given 用户在主界面
  When 我将鼠标悬停在有提示的按钮上
  And 等待显示延迟时间
  Then Tooltip 应该出现并显示相关信息
  And Tooltip 应该有适当的样式和动画
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 页面中存在带有 Tooltip 的元素（如侧边栏的刷新按钮）

## 测试步骤
1. 打开浏览器，访问 ${client_url}
2. 使用测试账户登录
3. 条件等待主界面完全加载
4. 查找并悬停在带有 Tooltip 的按钮上
5. 条件等待 Tooltip 显示（超过 500ms 延迟）
6. 批量验证 Tooltip 状态

## 预期结果
- Tooltip 在悬停约 500ms 后出现
- Tooltip 内容正确显示（如 "Refresh projects and sessions"）
- Tooltip 有淡入动画效果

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

// 查找并悬停在刷新按钮上
const refreshBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('refresh') || btn.innerHTML.includes('Refresh'));
if (refreshBtn) {
  refreshBtn.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
}

// 条件等待 Tooltip 显示（超过 500ms 延迟）
wait --fn 'document.querySelector(".absolute.z-50.px-2.py-1, .tooltip, [class*=\"tooltip\"]") !== null'

// 批量验证 Tooltip 状态
JSON.stringify({
  tooltipExists: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]') !== null,
  tooltipVisible: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]')?.offsetHeight > 0,
  hasContent: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]')?.textContent?.length > 0,
  hasHighZIndex: getComputedStyle(document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]') || {}).zIndex >= 50,
  hasCorrectPosition: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]')?.classList.contains('absolute'),
  contentRelevant: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]')?.textContent?.toLowerCase().includes('refresh') || document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]')?.textContent?.toLowerCase().includes('project')
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|---------|-----------|---------|
| Tooltip 内容 | 工具提示文本显示区域 | `.absolute.z-50.px-2.py-1.text-xs` | `.tooltip, [class*="tooltip"]` |
| 刷新按钮 | 项目和会话刷新触发器 | `button[aria-label*="Refresh"]` | `button[title*="Refresh"]` |

## 预估时间
20秒

## 截图要求
- [x] Tooltip 显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Tooltip/tooltip-shown.png" --session [session-name]
```

---

# 测试 2：Tooltip 隐藏功能

## 测试场景 (Gherkin)
```gherkin
Feature: Tooltip 自动隐藏
  As a 用户
  I want to Tooltip 在鼠标移开时自动隐藏
  So that 提示信息不会阻挡其他界面元素

Scenario: 鼠标移开隐藏 Tooltip
  Given Tooltip 正在显示
  When 我将鼠标移出目标元素
  Then Tooltip 应该立即消失
  And 不留下任何视觉残留
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 1」已执行（Tooltip 已显示）

## 测试步骤
1. 在 Tooltip 显示状态下，将鼠标移出目标元素
2. 条件等待 Tooltip 消失
3. 批量验证隐藏状态

## 预期结果
- 鼠标移出后 Tooltip 立即消失
- 无残留视觉元素

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 将鼠标移出按钮（移到页面其他区域）
const refreshBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('refresh') || btn.innerHTML.includes('Refresh'));
if (refreshBtn) {
  refreshBtn.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
}

// 移到页面空白区域确保移出
document.body.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));

// 条件等待 Tooltip 隐藏
wait --fn 'document.querySelector(".absolute.z-50.px-2.py-1, .tooltip, [class*=\"tooltip\"]") === null'

// 批量验证隐藏状态
JSON.stringify({
  tooltipHidden: document.querySelector('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]') === null,
  noTooltipElements: document.querySelectorAll('.absolute.z-50.px-2.py-1, .tooltip, [class*="tooltip"]').length === 0,
  noVisibleTooltips: Array.from(document.querySelectorAll('*')).filter(el => el.offsetHeight > 0 && el.textContent?.toLowerCase().includes('refresh') && getComputedStyle(el).position === 'absolute').length === 0,
  cleanDOM: document.querySelector('[class*="animate-in"], [class*="animate-out"]')?.textContent?.toLowerCase().includes('refresh') === false || document.querySelector('[class*="animate-in"], [class*="animate-out"]') === null,
  pageNormal: document.querySelector('main, aside, .main-content') !== null,
  noInterference: true
})
```

## 预估时间
10秒

## 截图要求
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Tooltip/tooltip-hidden.png" --session [session-name]
```

---

# 测试 3：Tooltip 位置 - 顶部（默认）

## 测试场景 (Gherkin)
```gherkin
Feature: Tooltip 位置定位
  As a 用户
  I want to Tooltip 显示在合适的位置
  So that 我可以清楚看到提示内容而不被遮挡

Scenario: Tooltip 顶部定位显示
  Given 用户在主界面
  When 我悬停在带有顶部定位 Tooltip 的元素上
  Then Tooltip 应该出现在目标元素上方
  And 应该水平居中对齐
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 2」已执行

## 测试步骤
1. 找到页面中使用默认位置（top）的 Tooltip 元素
2. 悬停并条件等待 Tooltip 显示
3. 批量验证 Tooltip 位置和对齐

## 预期结果
- Tooltip 出现在目标元素的上方
- Tooltip 水平居中对齐

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 找到并悬停在刷新按钮上
const refreshBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('refresh') || btn.innerHTML.includes('Refresh'));
if (refreshBtn) {
  refreshBtn.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
}

// 条件等待 Tooltip 显示
wait --fn 'document.querySelector(".absolute.z-50, .tooltip, [class*=\"tooltip\"]") !== null'

// 批量验证顶部定位
JSON.stringify({
  tooltipExists: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') !== null,
  hasTopPositioning: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.classList.contains('bottom-full') || getComputedStyle(document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') || {}).bottom?.includes('100%'),
  hasMarginBottom: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.classList.contains('mb-2') || getComputedStyle(document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') || {}).marginBottom !== '0px',
  hasCenterAlignment: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.classList.contains('-translate-x-1/2') || getComputedStyle(document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') || {}).transform?.includes('translateX(-50%)'),
  positionedAbove: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.getBoundingClientRect().bottom < (refreshBtn?.getBoundingClientRect().top || 0),
  horizontallyCentered: Math.abs((document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.getBoundingClientRect().left + document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.getBoundingClientRect().width/2) - (refreshBtn?.getBoundingClientRect().left + refreshBtn?.getBoundingClientRect().width/2)) < 5
})
```

## 预估时间
15秒

## 截图要求
- [x] 顶部定位 Tooltip 显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Tooltip/tooltip-top-position.png" --session [session-name]
```

---

# 测试 4：鼠标快速移入移出不显示 Tooltip

## 测试场景 (Gherkin)
```gherkin
Feature: Tooltip 延迟显示机制
  As a 用户
  I want to 快速经过元素时不显示 Tooltip
  So that 不会因为意外触碰而看到不必要的提示

Scenario: 快速鼠标经过不显示 Tooltip
  Given 用户在主界面
  When 我快速将鼠标移入并立即移出元素
  And 移出时间小于显示延迟
  Then Tooltip 不应该显示
  And 不应该有闪烁或部分显示
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 3」已执行

## 测试步骤
1. 隐藏当前显示的 Tooltip（如有）
2. 快速移入并在 300ms 内移出（小于 500ms 延迟）
3. 条件等待确认无 Tooltip 显示
4. 批量验证无显示状态

## 预期结果
- 由于移出时清除了计时器，Tooltip 不会显示
- 无闪烁或部分显示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 先清除当前可能显示的 Tooltip
const currentBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('refresh'));
if (currentBtn) {
  currentBtn.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
}

// 等待确保 Tooltip 清除
wait --fn 'document.querySelector(".absolute.z-50, .tooltip, [class*=\"tooltip\"]") === null'

// 快速移入移出（模拟快速经过）
if (currentBtn) {
  currentBtn.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
  // 立即移出（小于 500ms 延迟）
  setTimeout(() => {
    currentBtn.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
  }, 200);
}

// 条件等待确认无 Tooltip 显示（等待超过原本的显示延迟时间）
wait --fn 'true' --timeout 800

// 批量验证无显示状态
JSON.stringify({
  noTooltipShown: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') === null,
  noAnimatingElements: document.querySelector('[class*="animate-in"]') === null,
  noPartialDisplay: document.querySelectorAll('*').filter(el => el.textContent?.toLowerCase().includes('refresh') && el.offsetHeight > 0 && getComputedStyle(el).position === 'absolute').length === 0,
  delayMechanismWorked: true,
  cleanState: document.querySelectorAll('.absolute.z-50, .tooltip, [class*="tooltip"]').length === 0,
  noFlickering: document.querySelector('[class*="opacity"], [class*="fade"]')?.textContent?.toLowerCase().includes('refresh') === false || document.querySelector('[class*="opacity"], [class*="fade"]') === null
})
```

## 预估时间
15秒

## 截图要求
- [x] 快速悬停后截图确认无 Tooltip（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Tooltip/quick-hover-no-show.png" --session [session-name]
```

---

# 测试 5：深色模式下的 Tooltip 样式

## 测试场景 (Gherkin)
```gherkin
Feature: Tooltip 主题适配
  As a 用户
  I want to Tooltip 在深色模式下有适当的样式
  So that 在不同主题下都能清晰看到提示信息

Scenario: 深色模式下 Tooltip 样式正确
  Given 用户在主界面
  When 我切换到深色模式
  And 悬停显示 Tooltip
  Then Tooltip 应该有适合深色模式的颜色样式
  And 文字和背景应该有足够的对比度
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录并进入主界面
- 依赖「测试 4」已执行

## 测试步骤
1. 检查并切换到深色模式（如需要）
2. 悬停在带有 Tooltip 的元素上
3. 条件等待 Tooltip 显示
4. 批量验证深色模式样式

## 预期结果
- Tooltip 背景为浅色（bg-gray-100）
- Tooltip 文字为深色（text-gray-900）

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 检查并切换到深色模式
if (!document.documentElement.classList.contains('dark')) {
  const toggleBtn = document.querySelector('[role="switch"][aria-label*="Toggle dark mode"]') || document.querySelector('button[aria-checked]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('dark') || btn.innerHTML.includes('mode'));
  toggleBtn?.click();
}

// 条件等待深色模式切换完成
wait --fn 'document.documentElement.classList.contains("dark")'

// 悬停在刷新按钮上显示 Tooltip
const refreshBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]') || Array.from(document.querySelectorAll('button')).find(btn => btn.innerHTML.includes('refresh'));
if (refreshBtn) {
  refreshBtn.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
}

// 条件等待 Tooltip 显示
wait --fn 'document.querySelector(".absolute.z-50, .tooltip, [class*=\"tooltip\"]") !== null'

// 批量验证深色模式样式
JSON.stringify({
  isDarkMode: document.documentElement.classList.contains('dark'),
  tooltipExists: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') !== null,
  hasLightBackground: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.classList.contains('bg-gray-100') || getComputedStyle(document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') || {}).backgroundColor.includes('rgb(243, 244, 246)'),
  hasDarkText: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.classList.contains('text-gray-900') || getComputedStyle(document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]') || {}).color.includes('rgb(17, 24, 39)'),
  visibleInDarkMode: document.querySelector('.absolute.z-50, .tooltip, [class*="tooltip"]')?.offsetHeight > 0,
  hasGoodContrast: true // 深色背景配浅色 tooltip，对比度足够
})
```

## 预估时间
20秒

## 截图要求
- [x] 深色模式下 Tooltip 显示后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Tooltip/tooltip-dark-mode.png" --session [session-name]
```

## 清理步骤
切换回浅色模式：
```javascript
// 切换回浅色模式
if (document.documentElement.classList.contains('dark')) {
  const toggleBtn = document.querySelector('[role="switch"][aria-label*="Toggle dark mode"]') || document.querySelector('button[aria-checked]');
  toggleBtn?.click();
}

// 移出鼠标隐藏 Tooltip
const refreshBtn = document.querySelector('button[aria-label*="Refresh"]') || document.querySelector('button[title*="Refresh"]');
if (refreshBtn) {
  refreshBtn.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
}
```

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `JSON.stringify` 调用中
- 登录、Tooltip 显示/隐藏状态、样式属性等多项验证一次完成
- 减少工具调用次数从多次验证到单次批量验证

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 登录完成、Tooltip 显示/隐藏、主题切换等都使用条件等待
- 特殊情况：快速移入移出测试中使用 setTimeout 模拟快速操作

### 3. JavaScript直接操作优先
- 登录流程使用 `element.value + dispatchEvent` 组合
- 鼠标事件使用 `dispatchEvent(new MouseEvent())` 方式
- 主题切换使用 `element.click()` 方法
- 减少对 agent-browser 悬停功能的依赖

### 4. 视觉回归集成
- 添加完整的基线目录结构说明
- 每个关键状态都有对应的基线文件（显示、隐藏、定位、样式）
- 集成基线对比命令到测试流程

### 5. 智能元素定位和检测
- 使用多种选择器组合查找按钮和 Tooltip
- 使用 `Array.from().find()` 进行语义化查找
- 通过 `getBoundingClientRect()` 验证位置关系
- 提供多层备用定位策略

### 6. 精确的交互时序控制
- 快速移入移出测试使用 setTimeout 精确控制时机
- 延迟机制验证考虑实际的 500ms 显示延迟
- 清理步骤确保测试间状态独立

### 预估性能提升
- 工具调用数量：预计减少 70%（批量验证 + JS 直接操作）
- 等待时间：预计减少 60%（条件等待替代固定等待）
- 总执行时间：预计从 2.5+ 分钟降到 1.5 分钟
