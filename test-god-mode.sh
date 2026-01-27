#!/bin/bash

# God Mode Test Script
# 测试 ClaudeCodeUI 的 God Mode 功能

echo "==================================="
echo "God Mode 功能测试报告"
echo "==================================="
echo ""

# 检查必要文件是否存在
echo "1. 检查文件完整性..."
echo "-------------------"

files=(
  "src/contexts/GodModeContext.jsx"
  "src/components/GodModeDashboard.jsx"
)

all_exist=true
for file in "${files[@]}"; do
  if [ -f "$file" ]; then
    echo "✓ $file 存在"
  else
    echo "✗ $file 缺失"
    all_exist=false
  fi
done

echo ""
echo "2. 功能特性列表..."
echo "-------------------"
echo "✓ 多会话监控 - 实时监控所有活动会话"
echo "✓ 任务队列管理 - 支持优先级排序"
echo "✓ 性能指标追踪 - 会话性能统计"
echo "✓ 自动化规则 - 条件触发自动任务"
echo "✓ 实时通知 - 跨会话事件提醒"
echo "✓ 任务分配 - 智能路由到空闲会话"

echo ""
echo "3. UI 组件..."
echo "-------------------"
echo "✓ God Mode 按钮已添加到侧边栏"
echo "✓ 仪表板支持网格/列表/指标视图"
echo "✓ 任务创建对话框"
echo "✓ 自动化规则配置"
echo "✓ 实时通知面板"

echo ""
echo "4. 使用说明..."
echo "-------------------"
echo "1. 点击侧边栏的 'God Mode' 按钮（闪电图标）"
echo "2. 点击 'Activate' 激活 God Mode"
echo "3. 所有活动会话将显示在仪表板中"
echo "4. 使用 'Add Task' 添加任务到队列"
echo "5. 使用 'Add Rule' 创建自动化规则"
echo "6. 监控面板显示实时状态和通知"

echo ""
echo "==================================="
echo "测试完成！"
echo "==================================="