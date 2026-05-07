/**
 * CacheTtlIndicator — displays prompt cache TTL countdown above the chat input.
 *
 * States:
 * - Remaining > 0: green/blue bar showing "⏱ 缓存还剩 Xm Ys | 继续此会话可节省 token"
 * - Remaining <= 0 (expired): gray bar showing "缓存已过期 — 继续等同于新开会话"
 * - No cache record: hidden
 */

import React from 'react';

import type { CacheTtlState } from '@/hooks/useCacheTtl';

interface CacheTtlIndicatorProps {
  cacheTtl: CacheTtlState;
}

function CacheTtlIndicator({ cacheTtl }: CacheTtlIndicatorProps) {
  const { remainingMs, expired, lastActivityAt } = cacheTtl;

  // Don't render if no cache activity has been recorded
  if (lastActivityAt === null) return null;

  if (expired || remainingMs === 0) {
    return (
      <div className="text-xs text-gray-400 dark:text-gray-500 px-3 py-1 text-center select-none">
        缓存已过期 — 继续等同于新开会话
      </div>
    );
  }

  const totalSeconds = Math.ceil((remainingMs ?? 0) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return (
    <div className="text-xs text-emerald-600 dark:text-emerald-400 px-3 py-1 text-center select-none">
      ⏱ 缓存还剩 {minutes}m {seconds.toString().padStart(2, '0')}s | 继续此会话可节省 token
    </div>
  );
}

export default React.memo(CacheTtlIndicator);
