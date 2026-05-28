import { Clock, Timer, Circle } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

import { cn } from '@/utils/twUtils';

import type { ScheduledTask } from '@/hooks/useScheduledTasks';
import type { TFunction } from '@/utils/sidebarUtils';

interface ScheduledTasksPopoverProps {
  tasks: ScheduledTask[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  t: TFunction;
}

/** Live countdown string. Returns translated 'now' once the fire time has passed. */
function formatCountdown(isoString: string | null, now: Date, t: TFunction): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '—';

  const diffMs = date.getTime() - now.getTime();

  if (diffMs <= 0) return t('scheduledTasks.now');

  const totalSec = Math.floor(diffMs / 1_000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.floor(totalMin / 60);

  if (hr > 0) return `${hr}h ${min}m`;
  if (min > 0) return `${min}m ${sec}s`;
  return `${sec}s`;
}

const ScheduledTasksPopover: React.FC<ScheduledTasksPopoverProps> = ({
  tasks,
  loading: _loading,
  onRefresh: _onRefresh,
  t,
}) => {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tick every second while popover is open for live countdown
  useEffect(() => {
    if (!open) return;
    const interval = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(interval);
  }, [open]);

  // Compute popover position when opening
  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverWidth = 320;

    let left = rect.right - popoverWidth;
    if (left < 8) left = 8;

    setPopoverStyle({
      position: 'fixed',
      top: rect.bottom + 4,
      left,
      width: popoverWidth,
    });
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open]);

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => setOpen(false), 200);
  };

  const handleTriggerEnter = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelClose();
    setOpen(true);
    setNow(new Date());
  };

  const handleTriggerLeave = () => {
    scheduleClose();
  };

  const handlePopoverEnter = () => {
    cancelClose();
  };

  const handlePopoverLeave = () => {
    scheduleClose();
  };

  const stopClick = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  // Cleanup timer on unmount
  useEffect(() => {
    return () => cancelClose();
  }, []);

  if (tasks.length === 0) return null;

  const activeCount = tasks.filter((tk) => tk.sessionActive).length;

  return (
    <>
      {/* Trigger button — always visible, hover to show popover */}
      <div
        ref={triggerRef}
        className={cn(
          'w-6 h-6 flex items-center justify-center rounded cursor-default transition-all duration-200 relative',
          'hover:bg-accent',
          open && 'bg-accent'
        )}
        onMouseEnter={handleTriggerEnter}
        onMouseLeave={handleTriggerLeave}
        onClick={stopClick}
        title={t('scheduledTasks.tooltip', { count: tasks.length })}
      >
        <Timer className="w-3.5 h-3.5 text-muted-foreground" />
        {activeCount > 0 && (
          <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 px-0.5 flex items-center justify-center bg-green-500 text-white text-[9px] font-bold rounded-full leading-none">
            {activeCount}
          </span>
        )}
      </div>

      {/* Popover content — hover-triggered with fixed positioning */}
      {open && (
        <div
          ref={popoverRef}
          style={popoverStyle}
          className={cn(
            'z-[100] max-h-96 overflow-y-auto',
            'bg-popover border border-border rounded-lg shadow-lg',
            'text-popover-foreground'
          )}
          onMouseEnter={handlePopoverEnter}
          onMouseLeave={handlePopoverLeave}
          onClick={stopClick}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-border">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-xs font-medium">{t('scheduledTasks.title')}</span>
              <span className="text-[10px] text-muted-foreground">({tasks.length})</span>
            </div>
          </div>

          {/* Task list */}
          <div className="py-1">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="px-3 py-2 hover:bg-accent/50 transition-colors border-b border-border/50 last:border-0"
                onClick={stopClick}
              >
                {/* Row 1: Status + Cron + Countdown */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Circle
                      className={cn(
                        'w-2 h-2 flex-shrink-0',
                        task.sessionActive
                          ? 'text-green-500 fill-green-500'
                          : 'text-yellow-500 fill-yellow-500'
                      )}
                    />
                    <span className="text-xs font-mono text-foreground truncate">
                      {task.cronHuman || task.cron}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground flex-shrink-0 tabular-nums">
                    {formatCountdown(task.nextFireTime, now, t)}
                  </span>
                </div>

                {/* Row 2: Prompt preview */}
                <div className="mt-1 text-[11px] text-muted-foreground leading-tight line-clamp-2">
                  {task.promptPreview}
                </div>

                {/* Row 3: Tags */}
                <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                  <span
                    className={cn(
                      'text-[9px] px-1 py-0.5 rounded font-medium',
                      task.sessionActive
                        ? 'bg-green-500/10 text-green-600 dark:text-green-400'
                        : 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400'
                    )}
                  >
                    {task.sessionActive
                      ? t('scheduledTasks.status.active')
                      : t('scheduledTasks.status.suspended')}
                  </span>
                  <span className="text-[9px] px-1 py-0.5 rounded bg-muted text-muted-foreground">
                    {task.recurring
                      ? t('scheduledTasks.tags.recurring')
                      : t('scheduledTasks.tags.oneShot')}
                  </span>
                  <span className="text-[9px] px-1 py-0.5 rounded bg-muted text-muted-foreground">
                    {task.durable
                      ? t('scheduledTasks.tags.durable')
                      : t('scheduledTasks.tags.sessionOnly')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};

export default ScheduledTasksPopover;
