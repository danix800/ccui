# 视觉回归测试目录结构说明

## 目录结构

```
nl-tests/
├── baselines/           # 视觉基线截图库
│   └── DarkModeToggle/  # 各组件的基线截图
│       ├── accessibility-baseline.png      # 可访问性测试基线
│       ├── light-mode-baseline.png         # 浅色模式基线
│       └── dark-mode-baseline.png          # 深色模式基线
├── tools/               # 工具脚本
│   └── visual-diff.js   # 视觉差异对比工具
└── reports/             # 测试报告和差异图片输出
    ├── visual-diff-report.png              # 视觉差异图片
    ├── visual-diff-report.json             # 测试报告 JSON
    └── [component]-[test]-diff.png         # 各测试差异图片
```

## 使用说明

### 1. 基线管理
- **首次运行**：截图自动保存为基线
- **基线更新**：当 UI 有意更改时，手动替换基线图片
- **版本控制**：基线图片可选择性提交到 git，建议重要基线提交

### 2. 差异检测
使用 `visual-diff.js` 工具进行像素级对比：
```bash
node nl-tests/tools/visual-diff.js \
  --baseline "baselines/Component/test-baseline.png" \
  --current "current-screenshot.png" \
  --threshold 0.05 \
  --output "reports/test-diff.png"
```

### 3. 阈值设置建议
- **严格组件** (如按钮、图标)：0.01-0.02 (1-2%)
- **一般组件** (如卡片、面板)：0.03-0.05 (3-5%)
- **复杂布局** (如整页布局)：0.05-0.10 (5-10%)

### 4. 报告文件
- PNG 文件：视觉差异高亮图片
- JSON 文件：详细测试数据和统计信息

## 最佳实践

1. **基线命名规范**：`[组件名]-[状态]-baseline.png`
2. **定期维护**：清理过期的报告文件
3. **CI 集成**：可集成到持续集成流程中
4. **人工审查**：自动化检测配合人工视觉审查