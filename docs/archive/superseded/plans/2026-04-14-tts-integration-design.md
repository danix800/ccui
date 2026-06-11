---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-tts-integration-design.md
---

# TTS Integration Design

**Date**: 2026-04-14
**Status**: Draft

## Overview

为 CCUI 集成 Text-to-Speech（文字转语音）功能，让用户可以听取 AI 回复和其他文本内容。设计重点在**两个维度的可扩展性**：

1. **输入源可扩展**：MVP 支持消息气泡，后续可扩展到笔记本、工具输出等
2. **引擎可替换**：MVP 使用 Web Speech API，后续可替换为 Edge TTS、OpenAI TTS 等，消费者无感

## Goals (MVP)

1. 每条 assistant 文本消息旁显示朗读按钮（copy 按钮左侧）
2. 支持播放/暂停/停止控制
3. Markdown 文本智能预处理（跳过代码块/表格，保留自然语言）
4. 连续朗读模式（自动朗读新到的 AI 回复）
5. 设置页可配置语音、语速、音量

## Non-Goals (MVP)

- 服务端 TTS 引擎（Edge TTS / OpenAI TTS）
- 笔记本 / 工具输出 / Canvas 的 TTS 支持
- 语音高亮跟随（高亮当前朗读的句子）
- 多语言自动切换

## Architecture

### 分层架构

```
┌─────────────────────────────────────────────────────┐
│                   消费者层 (Consumers)                │
│  TTSButton │ AutoReadController │ NotebookTTS │ ... │
├─────────────────────────────────────────────────────┤
│                TTSContext (React Context)             │
│  全局状态 │ 播放控制 │ 设置持久化 │ 引擎生命周期       │
├─────────────────────────────────────────────────────┤
│              PlaybackController (Core)               │
│  播放队列 │ 状态机 │ 分段管理 │ 事件分发               │
├──────────────────────┬──────────────────────────────┤
│   TextProcessor      │      ITTSEngine 接口          │
│  Markdown→朗读文本    │  speak│pause│resume│stop      │
│  按 source 策略分流   │  getVoices│getState│events    │
├──────────────────────┼──────────────────────────────┤
│                      │  WebSpeechEngine (MVP)        │
│                      │  EdgeTTSEngine (Phase 2)      │
│                      │  OpenAITTSEngine (Phase 3)    │
└──────────────────────┴──────────────────────────────┘
```

### 关键原则

- **消费者只依赖 TTSContext**，不直接接触引擎
- **PlaybackController 不知道引擎实现**，通过 ITTSEngine 接口操作
- **TextProcessor 按 source 类型分流**，每种输入源有独立的预处理策略
- **新增输入源** = 新增一个 TextProcessor 策略 + 一个 UI 按钮
- **替换引擎** = 新增一个 ITTSEngine 实现 + 修改设置页的引擎选择

## Core API Design

### ITTSEngine — 引擎抽象接口

```typescript
/**
 * TTS 引擎抽象接口。
 * 所有引擎（Web Speech API、Edge TTS、OpenAI TTS 等）实现此接口。
 * 消费者通过 PlaybackController 间接使用，不直接依赖具体引擎。
 */
interface ITTSEngine {
  /** 引擎标识名 */
  readonly name: string;

  /** 是否支持流式音频（Web Speech 不支持，Edge TTS 支持） */
  readonly supportsStreaming: boolean;

  /**
   * 朗读一组文本片段。引擎负责按顺序播放。
   * 调用前必须确保上一次播放已 stop。
   */
  speak(segments: TextSegment[], options: SpeakOptions): void;

  /** 暂停当前播放 */
  pause(): void;

  /** 恢复暂停的播放 */
  resume(): void;

  /** 停止播放并清空队列 */
  stop(): void;

  /** 当前引擎状态 */
  getState(): EngineState;

  /** 获取可用语音列表（异步，某些引擎需要网络请求） */
  getVoices(): Promise<TTSVoice[]>;

  /** 事件监听 */
  on(event: TTSEngineEvent, callback: TTSEventCallback): void;
  off(event: TTSEngineEvent, callback: TTSEventCallback): void;

  /** 释放资源 */
  dispose(): void;
}

/** 引擎状态 */
type EngineState = 'idle' | 'speaking' | 'paused';

/** 引擎事件 */
type TTSEngineEvent =
  | 'segment-start' // 开始朗读某个片段，payload: { index: number }
  | 'segment-end' // 某个片段朗读完毕，payload: { index: number }
  | 'end' // 所有片段播放完毕
  | 'error'; // 播放出错，payload: { error: Error }

/** 文本片段 */
interface TextSegment {
  /** 要朗读的文本 */
  text: string;
  /** 片段类型（用于 UI 高亮等，引擎不关心） */
  type: 'paragraph' | 'heading' | 'list-item' | 'placeholder';
  /** 原始 Markdown 位置偏移（用于未来的高亮跟随） */
  sourceOffset?: { start: number; end: number };
}

/** 朗读选项 */
interface SpeakOptions {
  voice?: TTSVoice;
  rate?: number; // 0.5 - 2.0, default 1.0
  volume?: number; // 0.0 - 1.0, default 1.0
  lang?: string; // BCP 47 language tag, e.g. 'zh-CN'
}

/** 语音描述 */
interface TTSVoice {
  id: string; // 引擎内部标识
  name: string; // 显示名称
  lang: string; // 语言代码
  engineName: string; // 所属引擎名
}
```

### TextProcessor — 文本预处理

```typescript
/**
 * 将原始内容转换为朗读用 TextSegment[]。
 * 按 source 类型使用不同策略。
 */
interface TextProcessorStrategy {
  /** 策略适用的 source 类型 */
  readonly sourceType: TTSSourceType;

  /** 将原始内容转为有序片段 */
  process(content: string): TextSegment[];
}

type TTSSourceType = 'message' | 'notebook' | 'tool-output';

/**
 * TextProcessor 入口函数（工厂模式）。
 * 根据 sourceType 选择对应策略。
 */
function processForTTS(content: string, source: TTSSourceType): TextSegment[];
```

### PlaybackController — 播放控制器

```typescript
/**
 * 管理播放队列和状态机。
 * 连接 TextProcessor 和 ITTSEngine，对上层提供简单的播放 API。
 */
interface PlaybackController {
  /** 朗读指定内容 */
  play(request: PlayRequest): void;

  /** 暂停/恢复/停止 */
  pause(): void;
  resume(): void;
  stop(): void;

  /** 当前播放状态 */
  readonly state: PlaybackState;

  /** 当前正在播放的请求 ID */
  readonly currentRequestId: string | null;

  /** 当前片段索引 */
  readonly currentSegmentIndex: number;

  /** 事件监听 */
  on(event: PlaybackEvent, callback: Function): void;
  off(event: PlaybackEvent, callback: Function): void;
}

interface PlayRequest {
  /** 唯一标识（如 messageId） */
  id: string;
  /** 原始文本内容 */
  content: string;
  /** 内容来源类型 */
  source: TTSSourceType;
}

type PlaybackState = 'idle' | 'playing' | 'paused';
type PlaybackEvent = 'state-change' | 'request-start' | 'request-end' | 'error';
```

### TTSContext — React 集成层

```typescript
interface TTSContextValue {
  // --- 播放控制 ---
  /** 朗读指定内容 */
  speak(id: string, content: string, source?: TTSSourceType): void;
  pause(): void;
  resume(): void;
  stop(): void;

  // --- 状态 ---
  state: PlaybackState;
  currentId: string | null;

  // --- 连续朗读 ---
  autoReadEnabled: boolean;
  toggleAutoRead(): void;

  // --- 设置 ---
  voices: TTSVoice[];
  selectedVoice: TTSVoice | null;
  setVoice(voice: TTSVoice): void;
  rate: number;
  setRate(rate: number): void;
  volume: number;
  setVolume(volume: number): void;

  // --- 能力查询 ---
  isSupported: boolean;
  engineName: string;
}
```

## Text Processing — Markdown 消息策略

MVP 的 `MessageTextProcessor` 处理规则：

| Markdown 元素         | 处理                         | 朗读示例       |
| --------------------- | ---------------------------- | -------------- |
| 普通段落              | 原样保留                     | "这是一段文字" |
| `**粗体**` / `*斜体*` | 去除标记                     | "粗体"         |
| `` `inline code` ``   | 保留文字                     | "inline code"  |
| ` ```code block``` `  | → placeholder 片段           | "代码块已跳过" |
| `\| 表格 \|`          | → placeholder 片段           | "表格已跳过"   |
| `[链接文字](url)`     | 只保留文字                   | "链接文字"     |
| `![图片](url)`        | → placeholder 片段           | "图片已跳过"   |
| `# 标题`              | 保留文字，type = 'heading'   | "标题文字"     |
| `- 列表项`            | 保留文字，type = 'list-item' | "列表项文字"   |
| `> 引用`              | 保留文字                     | "引用文字"     |
| `---` 分隔线          | 跳过                         | —              |
| HTML 标签             | 去除标签                     | 保留文本内容   |

**长文本分段**：按段落（空行分隔）生成独立 TextSegment。每个 segment 控制在 200 字以内（Web Speech API 长文本稳定性考虑），超长段落按句号/换行二次切分。

## UI Components

### TTSButton

放置位置：`MessageTimestamp.tsx`，copy 按钮**左侧**。

```
[🔊] [📋 Copy]    timestamp
```

**状态变化：**

| 状态             | 图标             | 可见性       | 点击行为                 |
| ---------------- | ---------------- | ------------ | ------------------------ |
| 空闲（非此消息） | Volume2 (lucide) | hover 时显示 | 开始朗读此消息           |
| 正在朗读此消息   | 动画音波图标     | 常驻显示     | 暂停                     |
| 暂停中（此消息） | Pause 图标       | 常驻显示     | 恢复                     |
| 正在朗读其他消息 | Volume2 (lucide) | hover 时显示 | 停止当前，开始朗读此消息 |

样式：跟随现有 CopyButton 的 `opacity-0 group-hover:opacity-100` 模式，但播放/暂停状态时始终可见（`opacity-100`）。

### AutoRead 指示器

连续朗读模式启用时，在聊天输入区域附近显示一个小指示器：

- 小圆点 + "连续朗读中" 文字
- 点击可关闭连续朗读

### TTS Settings

在 `AppearanceSettings.tsx` 新增 "语音朗读" 区域：

```
── 语音朗读 ──────────────────────
  语音引擎    [Web Speech API ▾]    (MVP 仅此选项)
  语音        [系统默认 ▾]          (列出 getVoices() 结果)
  语速        [━━━●━━━] 1.0x
  音量        [━━━━━●━] 0.8
  连续朗读    [  开关  ]
  [▶ 试听]                         (播放示例文本)
──────────────────────────────────
```

## Continuous Read Mode

### 触发逻辑

```
新 assistant 消息到达
  → 检查 autoReadEnabled === true
  → 检查消息是否完成（非流式中间态）
  → 检查消息是否为纯文本/Markdown 类型（非 tool_use / thinking）
  → 调用 speak(messageId, content, 'message')
```

### 流式消息处理

- 消息流式传输中（content 持续变化）**不触发** TTS
- 检测消息完成的方式：监听消息流结束事件（message 的 `isStreaming` 标志变为 false，或下一条消息到达）
- 用户手动 `stop()` 不会关闭 autoRead，下一条新消息仍会自动朗读

## Web Speech Engine — MVP 实现细节

### 长文本分段播放

Web Speech API 在某些浏览器上对长文本不稳定（Chrome 在约 15 秒后静默停止）。解决方案：

1. TextProcessor 将内容切分为多个 TextSegment（每段 ≤ 200 字）
2. WebSpeechEngine 维护内部队列，每个 segment 创建一个 `SpeechSynthesisUtterance`
3. 通过 `utterance.onend` 事件串联播放下一段
4. 暂停/恢复作用于当前 utterance

### 语音列表

`speechSynthesis.getVoices()` 在某些浏览器中异步加载（Chrome 需要监听 `voiceschanged` 事件）。WebSpeechEngine 在初始化时处理这个异步性，确保 `getVoices()` 返回完整列表。

### 浏览器兼容性

Web Speech API Synthesis 自 2018 年起在所有现代浏览器中可用（Chrome, Firefox, Safari, Edge）。不需要 polyfill。

## localStorage Keys

| Key                  | 类型    | 默认值          | 说明             |
| -------------------- | ------- | --------------- | ---------------- |
| `ccui-tts-voice`     | string  | `''` (系统默认) | 选中的语音名称   |
| `ccui-tts-rate`      | number  | `1.0`           | 语速             |
| `ccui-tts-volume`    | number  | `1.0`           | 音量             |
| `ccui-tts-auto-read` | boolean | `false`         | 连续朗读开关     |
| `ccui-tts-engine`    | string  | `'web-speech'`  | 当前引擎（预留） |

## File Changes

| 操作 | 文件                                                      | 说明                             |
| ---- | --------------------------------------------------------- | -------------------------------- |
| 新建 | `src/tts/types.ts`                                        | 所有 TTS 类型定义                |
| 新建 | `src/tts/engines/ITTSEngine.ts`                           | 引擎接口（re-export from types） |
| 新建 | `src/tts/engines/WebSpeechEngine.ts`                      | Web Speech API 引擎实现          |
| 新建 | `src/tts/PlaybackController.ts`                           | 播放控制器                       |
| 新建 | `src/tts/processors/index.ts`                             | TextProcessor 入口               |
| 新建 | `src/tts/processors/message-processor.ts`                 | Markdown 消息预处理策略          |
| 新建 | `src/tts/TTSContext.tsx`                                  | React Context Provider           |
| 新建 | `src/tts/useTTS.ts`                                       | 便捷 hook                        |
| 新建 | `src/components/shared/TTSButton.tsx`                     | 朗读按钮组件                     |
| 修改 | `src/features/chat/components/MessageTimestamp.tsx`       | 添加 TTSButton                   |
| 修改 | `src/features/chat/components/ChatInterface.tsx`          | 连续朗读监听                     |
| 修改 | `src/features/settings/components/AppearanceSettings.tsx` | TTS 设置 UI                      |
| 修改 | `src/App.tsx` 或顶层 layout                               | 包裹 TTSProvider                 |

## Future Extensibility

### 新增输入源（如笔记本）

1. 新建 `src/tts/processors/notebook-processor.ts` 实现 `TextProcessorStrategy`
2. 在 `processors/index.ts` 注册新策略
3. 在笔记本 UI 中添加 TTSButton，调用 `speak(id, content, 'notebook')`
4. 无需修改引擎层或 TTSContext

### 替换/新增引擎（如 Edge TTS）

1. 新建 `src/tts/engines/EdgeTTSEngine.ts` 实现 `ITTSEngine`
2. 后端新增 `/api/tts/edge` 路由（Edge TTS 需要服务端代理）
3. 在设置页的引擎选择中添加选项
4. TTSContext 根据 `ccui-tts-engine` 设置实例化对应引擎
5. 无需修改消费者层（TTSButton 等）
