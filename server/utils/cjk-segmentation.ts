import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * Chinese stopwords — high-frequency function words that add no search value.
 * Used by both jieba tokenization path (to filter jieba tokens) and
 * the CJK segmentation fallback path (to split runs at stopwords).
 */
export const CJK_STOPWORDS = new Set([
  '的',
  '是',
  '了',
  '在',
  '有',
  '和',
  '就',
  '不',
  '也',
  '都',
  '而',
  '及',
  '与',
  '或',
  '但',
  '把',
  '被',
  '从',
  '到',
  '对',
  '为',
  '这',
  '那',
  '他',
  '她',
  '它',
  '我',
  '你',
  '们',
  '着',
  '过',
  '吗',
  '呢',
  '吧',
  '啊',
  '呀',
  '个',
  '么',
  '之',
  '去',
]);

/**
 * Multi-character CJK stopwords — high-frequency action/instruction words
 * that appear constantly in task descriptions but carry zero discriminative value
 * for knowledge retrieval. Examples: "继续", "提交", "暂停".
 *
 * These are separate from CJK_STOPWORDS (single-char function words used by
 * the segmenter's character-level splitting logic).
 * Used only in extractKeywords() to filter jieba/segmentation output.
 */
export const CJK_ACTION_STOPWORDS = new Set([
  // Common action/instruction verbs
  '继续',
  '提交',
  '暂停',
  '停止',
  '完成',
  '开始',
  '执行',
  '确认',
  '检查',
  '查看',
  '修改',
  '改进',
  '运行',
  '启动',
  '关闭',
  '删除',
  '保存',
  '取消',
  '重试',
  '刷新',
  // Generic request phrases
  '帮我',
  '需要',
  '可以',
  '然后',
  '看看',
  '一下',
  '按需',
  '尽量',
  // Generic demonstratives / fillers
  '好的',
  '这个',
  '那个',
  '什么',
  '怎么',
  '如何',
  '为什么',
  '已经',
  '还是',
  '或者',
  '应该',
  '不要',
  '没有',
  '是否',
  '谢谢',
  '感谢',
]);

/** Unicode range check for CJK Unified Ideographs (basic + ext A) */
function isCJK(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf);
}

/**
 * Check whether a string contains any CJK characters.
 */
export function containsCJK(text: string): boolean {
  for (const ch of text) {
    if (isCJK(ch)) return true;
  }
  return false;
}

/**
 * Segment mixed CJK/Latin text into tokens (fallback when jieba is unavailable).
 *
 * Strategy:
 * 1. Split by punctuation (Chinese + English) and whitespace
 * 2. Within each segment, separate CJK runs from Latin runs
 * 3. CJK runs are split at stopword characters, keeping sub-runs of length >= 2
 * 4. Latin runs are lowercased and split by \W+
 *
 * Example: "帮我优化 WebSocket 重连逻辑" →
 *   ["帮我优化", "websocket", "重连逻辑"]
 *
 * Example: "修复知识注入的中文分词问题" →
 *   ["修复", "知识注入", "中文分词", "问题"]  (的 is a stopword, splits the run)
 */
export function segmentCJKText(text: string): string[] {
  const segments = text.split(/[，。！？；：、,.!?;:\n\r\t\s]+/).filter(Boolean);
  const tokens: string[] = [];

  for (const segment of segments) {
    let currentRun = '';
    let currentIsCJK = false;

    for (const ch of segment) {
      const charIsCJK = isCJK(ch);

      if (currentRun === '') {
        currentRun = ch;
        currentIsCJK = charIsCJK;
        continue;
      }

      if (charIsCJK === currentIsCJK) {
        currentRun += ch;
      } else {
        flushRun(currentRun, currentIsCJK, tokens);
        currentRun = ch;
        currentIsCJK = charIsCJK;
      }
    }

    if (currentRun) {
      flushRun(currentRun, currentIsCJK, tokens);
    }
  }

  log.debug('CJK segmentation fallback', { input: text.slice(0, 80), tokens });
  return tokens;
}

function flushRun(run: string, isCJKRun: boolean, tokens: string[]): void {
  if (isCJKRun) {
    let subRun = '';
    for (const ch of run) {
      if (CJK_STOPWORDS.has(ch)) {
        if (subRun.length >= 2) tokens.push(subRun);
        subRun = '';
      } else {
        subRun += ch;
      }
    }
    if (subRun.length >= 2) tokens.push(subRun);
  } else {
    const words = run.toLowerCase().split(/\W+/).filter(Boolean);
    tokens.push(...words);
  }
}
