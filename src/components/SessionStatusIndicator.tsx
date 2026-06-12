import React from 'react';

import { cn } from '@/utils/twUtils';

interface SessionStatusIndicatorProps {
  className?: string;
  showLabel?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  status?: 'running' | 'waiting_input' | 'completed' | 'failed' | 'idle' | string;
}

// Session status constants (matching backend)
const SESSION_STATUS = {
  RUNNING: 'running',
  WAITING_INPUT: 'waiting_input',
  COMPLETED: 'completed',
  FAILED: 'failed',
  IDLE: 'idle',
};

const statusConfig = {
  [SESSION_STATUS.RUNNING]: {
    color: 'bg-blue-500',
    pulseColor: 'bg-blue-400',
    label: 'Running',
    icon: '●',
    animate: true,
  },
  [SESSION_STATUS.WAITING_INPUT]: {
    color: 'bg-amber-500',
    pulseColor: 'bg-amber-400',
    label: 'Waiting for input',
    icon: '◐',
    animate: true,
  },
  [SESSION_STATUS.COMPLETED]: {
    color: 'bg-green-500',
    pulseColor: 'bg-green-400',
    label: 'Completed',
    icon: '✓',
    animate: false,
  },
  [SESSION_STATUS.FAILED]: {
    color: 'bg-red-500',
    pulseColor: 'bg-red-400',
    label: 'Failed',
    icon: '✗',
    animate: false,
  },
  [SESSION_STATUS.IDLE]: {
    color: 'bg-gray-400',
    pulseColor: 'bg-gray-300',
    label: 'Idle',
    icon: '○',
    animate: false,
  },
};

const SessionStatusIndicator: React.FC<SessionStatusIndicatorProps> = ({
  status,
  size = 'sm',
  showLabel = false,
  className,
}) => {
  const config =
    (status && statusConfig[status as keyof typeof statusConfig]) ||
    statusConfig[SESSION_STATUS.IDLE];

  const sizeClasses = {
    xs: 'w-1.5 h-1.5',
    sm: 'w-2 h-2',
    md: 'w-2.5 h-2.5',
    lg: 'w-3 h-3',
  };

  const dotSize = sizeClasses[size] || sizeClasses.sm;

  // Note: previously rendered an `animate-ping` overlay when `config.animate` was true.
  // That overlay ran an infinite CSS animation per indicator and was a major contributor to
  // sustained Chrome GPU-process load on busy session lists (compositor never went idle).
  // Status is already differentiated by `config.color`; the ping was purely decorative.
  return (
    <div className={cn('flex items-center gap-1.5', className)} title={config.label}>
      <div className="relative">
        <div className={cn(dotSize, 'rounded-full', config.color)} />
      </div>
      {showLabel && <span className="text-xs text-muted-foreground">{config.label}</span>}
    </div>
  );
};

export default SessionStatusIndicator;
export { SESSION_STATUS };
