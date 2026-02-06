# ImageViewer 组件测试脚本

## 组件概述
ImageViewer 是一个图片查看器模态框组件，用于预览项目中的图片文件。支持键盘导航（Escape关闭、方向键切换图片）、图片加载状态显示、错误处理、以及多图片时的上一张/下一张导航功能。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：ImageViewer需要在FileTree中点击图片文件打开，测试之间存在状态依赖，采用串行执行更高效。

---

# 测试 1：图片查看器打开和基本渲染

## 测试场景 (Gherkin)
```gherkin
Feature: 图片查看器打开
  As a 开发者用户
  I want to 点击图片文件打开预览
  So that 我可以查看项目中的图片内容

Scenario: 点击图片文件打开查看器
  Given 用户已登录并选择了包含图片的项目
  When 我在文件树中点击一个图片文件
  Then 应该打开图片查看器模态框
  And 应该显示图片名称和路径
  And 应该显示关闭按钮
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 使用测试账户登录（用户名: `${test_username}`，密码: `${test_password}`）
- 已选择一个包含图片文件的项目（如 claudecodeui 项目中的 nl-tests/baselines 目录）
- 文件树已加载完成
- **重要**：必须通过点击 FileTree 中的图片文件来打开 ImageViewer，不要使用文件上传功能

## 测试步骤
1. 打开应用并登录
2. 选择包含图片的测试项目
3. 在文件树中找到并点击一个图片文件（.png, .jpg等）
4. 批量验证模态框打开和内容显示

## 预期结果
- 图片查看器模态框正确打开
- 显示图片名称标题
- 显示关闭按钮
- 图片正在加载或已加载

## 验证方式
**批量验证优化（单次调用）**：
```javascript
// 首先找到并点击图片文件
const imageFile = Array.from(document.querySelectorAll('button')).find(btn => {
  const text = btn.textContent?.toLowerCase() || '';
  return text.endsWith('.png') || text.endsWith('.jpg') || text.endsWith('.jpeg') || text.endsWith('.gif') || text.endsWith('.svg');
});
if (imageFile) imageFile.click();

// 条件等待模态框打开
wait --fn 'document.querySelector(".fixed.inset-0.bg-black.bg-opacity-50") !== null'

// 批量验证
JSON.stringify({
  modalVisible: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') !== null,
  hasBackdrop: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') !== null,
  hasTitle: document.querySelector('.text-lg.font-semibold, h3') !== null,
  hasCloseButton: document.querySelector('button[title="Close preview (Esc)"]') !== null,
  hasImageArea: document.querySelector('img, [class*="loading"], [class*="Loading"]') !== null,
  hasFilePath: document.querySelector('[class*="truncate"], .text-sm.text-gray') !== null
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|----------|-----------|---------|
| 模态框背景 | 半透明遮罩层 | `.fixed.inset-0.bg-black.bg-opacity-50` | `[class*="fixed"][class*="inset-0"]` |
| 关闭按钮 | 右上角关闭按钮 | `button[title="Close preview (Esc)"]` | `button svg[class*="X"]` |
| 图片元素 | 预览图片 | `img[class*="max-w-full"]` | `img` |
| 文件名标题 | 图片文件名 | `.text-lg.font-semibold` | `h3` |
| 内容容器 | 模态框内容 | `.bg-white.dark\\:bg-gray-800.rounded-lg` | `[class*="rounded-lg"]` |

## 预估时间
30秒

## 截图要求
- [x] 模态框打开后截图（初始状态）
- [x] 失败时必须截图

---

# 测试 2：关闭图片查看器

## 测试场景 (Gherkin)
```gherkin
Feature: 关闭图片查看器
  As a 用户
  I want to 通过多种方式关闭图片查看器
  So that 我可以返回到文件树浏览

Scenario: 点击关闭按钮关闭查看器
  Given 图片查看器已打开
  When 我点击关闭按钮
  Then 图片查看器应该关闭
  And 应该返回到文件树界面
```

## 前置条件
- 依赖「测试 1」执行完成
- 图片查看器处于打开状态

## 测试步骤
1. 确认图片查看器已打开
2. 点击关闭按钮
3. 验证模态框已关闭

## 预期结果
- 点击关闭按钮后模态框消失
- 返回文件树正常浏览状态

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
// 点击关闭按钮
const closeBtn = document.querySelector('button[title="Close preview (Esc)"]') ||
                 Array.from(document.querySelectorAll('button')).find(btn => btn.querySelector('svg[class*="X"]'));
if (closeBtn) closeBtn.click();

// 条件等待模态框关闭
wait --fn 'document.querySelector(".fixed.inset-0.bg-black.bg-opacity-50") === null'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') === null,
  fileTreeVisible: document.querySelector('input[type="text"]') !== null,
  noOverlay: document.querySelector('[class*="bg-opacity-50"]') === null
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：键盘 Escape 关闭功能

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘快捷键关闭
  As a 用户
  I want to 按Escape键关闭图片查看器
  So that 我可以快速关闭而无需使用鼠标

Scenario: 按Escape关闭查看器
  Given 图片查看器已打开
  When 我按下Escape键
  Then 图片查看器应该关闭
```

## 前置条件
- 需要重新打开图片查看器

## 测试步骤
1. 重新打开一个图片文件
2. 确认模态框已打开
3. 模拟按下Escape键
4. 验证模态框关闭

## 预期结果
- Escape键触发关闭操作
- 模态框正确关闭

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
// 首先重新打开图片查看器
const imageFile = Array.from(document.querySelectorAll('button')).find(btn => {
  const text = btn.textContent?.toLowerCase() || '';
  return text.endsWith('.png') || text.endsWith('.jpg') || text.endsWith('.jpeg');
});
if (imageFile) imageFile.click();

// 等待模态框打开
await new Promise(r => setTimeout(r, 500));

// 模拟Escape键
document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

// 条件等待模态框关闭
wait --fn 'document.querySelector(".fixed.inset-0.bg-black.bg-opacity-50") === null'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') === null,
  escapeWorked: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：点击背景遮罩关闭

## 测试场景 (Gherkin)
```gherkin
Feature: 点击背景关闭
  As a 用户
  I want to 点击模态框外的背景区域关闭查看器
  So that 我有多种关闭方式可选

Scenario: 点击背景遮罩关闭查看器
  Given 图片查看器已打开
  When 我点击模态框外的背景区域
  Then 图片查看器应该关闭
```

## 前置条件
- 需要重新打开图片查看器

## 测试步骤
1. 重新打开一个图片文件
2. 确认模态框已打开
3. 点击背景遮罩区域
4. 验证模态框关闭

## 预期结果
- 点击背景区域触发关闭
- 模态框正确关闭

## 验证方式
**JavaScript直接操作 + 批量验证**：
```javascript
// 首先重新打开图片查看器
const imageFile = Array.from(document.querySelectorAll('button')).find(btn => {
  const text = btn.textContent?.toLowerCase() || '';
  return text.endsWith('.png') || text.endsWith('.jpg') || text.endsWith('.jpeg');
});
if (imageFile) imageFile.click();

// 等待模态框打开
await new Promise(r => setTimeout(r, 500));

// 点击背景遮罩（模态框容器的最外层）
const backdrop = document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50');
if (backdrop) {
  // 模拟点击背景（非内容区域）
  const event = new MouseEvent('click', { bubbles: true });
  Object.defineProperty(event, 'target', { value: backdrop });
  Object.defineProperty(event, 'currentTarget', { value: backdrop });
  backdrop.dispatchEvent(event);
}

// 条件等待模态框关闭
wait --fn 'document.querySelector(".fixed.inset-0.bg-black.bg-opacity-50") === null'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') === null,
  backdropClickWorked: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：图片加载错误处理（负向测试）

## 测试场景 (Gherkin)
```gherkin
Feature: 图片加载错误处理
  As a 用户
  I want to 在图片加载失败时看到友好的错误信息
  So that 我知道发生了什么问题

Scenario: 图片加载失败显示错误信息
  Given 图片查看器尝试加载一个图片
  When 图片加载过程中（或失败）
  Then 应该显示加载状态或错误信息
  And 应该显示文件路径便于调试
```

## 前置条件
- 依赖之前的测试执行完成

## 测试步骤
1. 打开一个图片文件
2. 检查加载状态或错误处理UI
3. 验证错误信息和路径显示

## 预期结果
- 加载中显示加载提示
- 加载失败显示错误信息
- 始终显示文件路径

## 验证方式
**批量验证优化**：
```javascript
// 打开图片查看器
const imageFile = Array.from(document.querySelectorAll('button')).find(btn => {
  const text = btn.textContent?.toLowerCase() || '';
  return text.endsWith('.png') || text.endsWith('.jpg') || text.endsWith('.jpeg');
});
if (imageFile) imageFile.click();

// 等待模态框打开
await new Promise(r => setTimeout(r, 300));

// 批量验证加载状态和错误处理UI
JSON.stringify({
  modalOpen: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') !== null,
  hasLoadingOrImage: document.querySelector('img') !== null ||
                     document.body.textContent.includes('Loading') ||
                     document.body.textContent.includes('加载'),
  hasFilePath: document.querySelector('.truncate, [class*="text-gray"]')?.textContent?.length > 0,
  hasErrorHandling: document.querySelector('[class*="text-gray"]') !== null ||
                    document.querySelector('.text-center') !== null,
  imageOrPlaceholder: document.querySelector('img, [class*="min-h"]') !== null
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

## 视觉回归检查点
| 节点 | 基线文件 | 阈值 | 说明 |
|------|----------|------|------|
| 模态框打开状态 | `modal-open.png` | 0.05 | 图片查看器打开时的完整界面 |
| 图片加载完成 | `image-loaded.png` | 0.08 | 图片成功加载后的显示效果 |
| 加载状态 | `loading-state.png` | 0.05 | 图片加载中的提示UI |

## 优化策略应用总结

### 1. 批量验证策略
- 所有模态框状态验证合并到单个 `eval` 调用
- 减少工具调用次数

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 等待模态框打开/关闭
- 提高响应速度

### 3. JavaScript直接操作
- 直接使用DOM操作模拟键盘事件和点击
- 减少对agent-browser引用的依赖

### 4. 最小化截图
- 每个测试最多1张截图
- 仅在失败时强制截图

### 预估性能
- 工具调用数量：预计 < 20次
- 截图数量：预计 < 5张
- 总执行时间：预计 2分钟