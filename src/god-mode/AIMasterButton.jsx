/**
 * AI Master Sidebar Button
 *
 * 在侧边栏添加 AI Master 按钮
 * 点击后打开对话界面
 */

import React, { useState } from 'react';
import { Brain, MessageSquare, Sparkles } from 'lucide-react';
import AIMasterChat from './AIMasterChat';

/**
 * AI Master 按钮组件 - 添加到侧边栏
 */
export function AIMasterButton({ className = '' }) {
  const [isChatOpen, setIsChatOpen] = useState(false);

  return (
    <>
      {/* 主按钮 - 紫色渐变效果 */}
      <button
        onClick={() => setIsChatOpen(true)}
        className={`
          relative group w-full
          flex items-center justify-center gap-2 px-4 py-3
          bg-gradient-to-r from-purple-500 to-pink-500
          hover:from-purple-600 hover:to-pink-600
          text-white font-medium rounded-lg
          transition-all duration-200 transform hover:scale-105
          shadow-lg hover:shadow-xl
          ${className}
        `}
        title="AI Master - 智能任务编排 (Alt+M)"
      >
        {/* 动画光效 */}
        <div className="absolute inset-0 rounded-lg overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
        </div>

        {/* 按钮内容 */}
        <div className="relative flex items-center gap-2">
          <Brain className="w-5 h-5" />
          <span>AI Master</span>
          <Sparkles className="w-4 h-4 animate-pulse" />
        </div>

        {/* 悬停提示 */}
        <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-900 text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap">
          与 AI 对话，自动编排任务
        </div>
      </button>

      {/* AI Master 聊天界面 */}
      <AIMasterChat
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        position="sidebar"
      />
    </>
  );
}

/**
 * 迷你 AI Master 按钮 - 用于紧凑空间
 */
export function AIMasterMiniButton({ onClick }) {
  return (
    <button
      onClick={onClick}
      className="p-2 rounded-lg bg-purple-100 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 hover:bg-purple-200 dark:hover:bg-purple-900/30 transition-colors"
      title="AI Master"
    >
      <Brain className="w-5 h-5" />
    </button>
  );
}

/**
 * 浮动 AI Master 按钮 - 固定在页面角落
 */
export function AIMasterFloatingButton() {
  const [isChatOpen, setIsChatOpen] = useState(false);

  // 如果聊天窗口已打开，不显示按钮
  if (isChatOpen) {
    return (
      <AIMasterChat
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        position="floating"
      />
    );
  }

  return (
    <button
      onClick={() => setIsChatOpen(true)}
      className="fixed bottom-6 right-6 z-40 group"
    >
      {/* 主按钮 */}
      <div className="relative">
        {/* 呼吸动画背景 */}
        <div className="absolute inset-0 bg-purple-500 rounded-full animate-ping opacity-20" />

        {/* 按钮本体 */}
        <div className="relative flex items-center justify-center w-14 h-14 bg-gradient-to-br from-purple-500 to-pink-500 rounded-full shadow-lg hover:shadow-xl transform transition-all hover:scale-110">
          <Brain className="w-7 h-7 text-white" />
        </div>

        {/* 状态指示器 */}
        <div className="absolute -top-1 -right-1 w-3 h-3 bg-green-400 rounded-full border-2 border-white animate-pulse" />
      </div>

      {/* 悬停标签 */}
      <div className="absolute bottom-full right-0 mb-2 px-3 py-2 bg-gray-900 text-white text-sm rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap">
        AI Master - 按 Alt+M 打开
      </div>
    </button>
  );
}

/**
 * 集成示例 - 如何添加到现有侧边栏
 */
export function SidebarWithAIMaster() {
  return (
    <div className="sidebar">
      {/* 其他侧边栏内容 */}

      {/* AI Master 区域 */}
      <div className="p-4 border-t border-gray-200 dark:border-gray-700">
        <div className="space-y-2">
          {/* AI Master 按钮 */}
          <AIMasterButton />

          {/* 或者使用迷你版本 */}
          {/* <AIMasterMiniButton onClick={() => {}} /> */}
        </div>
      </div>

      {/* God Mode 按钮（保留原有功能） */}
      <div className="p-4">
        <button className="w-full flex items-center gap-2 px-4 py-2 bg-yellow-500 text-white rounded-lg">
          <Zap className="w-5 h-5" />
          God Mode
        </button>
      </div>
    </div>
  );
}

// CSS 动画（添加到全局样式）
const animationStyles = `
@keyframes shimmer {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(200%);
  }
}

.animate-shimmer {
  animation: shimmer 3s infinite;
}
`;

// 导出样式（需要注入到页面）
export const injectStyles = () => {
  const style = document.createElement('style');
  style.textContent = animationStyles;
  document.head.appendChild(style);
};

export default AIMasterButton;