import React, { useMemo } from 'react';

export interface SparklineProps {
  data: number[];
  labels?: string[];
  /** Internal coordinate width for the viewBox (default 200). The SVG stretches to fill its container. */
  width?: number;
  /** SVG height in pixels (default 40). */
  height?: number;
  color?: string;
  fillOpacity?: number;
  showDots?: boolean;
  showLastValue?: boolean;
  formatValue?: (v: number) => string;
  trend?: 'up' | 'down' | 'neutral';
}

export const Sparkline: React.FC<SparklineProps> = ({
  data,
  labels = [],
  width = 200,
  height = 40,
  color = 'currentColor',
  fillOpacity = 0.1,
  showDots = false,
  showLastValue = true,
  formatValue = (v) => String(v),
  trend,
}) => {
  const { pathD, areaD, points, lastValue } = useMemo(() => {
    const validData = data.map((v, i) => ({ v, i })).filter((d) => d.v != null);
    if (validData.length === 0) {
      return { pathD: '', areaD: '', points: [], lastValue: null };
    }

    const values = validData.map((d) => d.v);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = maxValue - minValue || 1;

    const padding = 4;
    const chartHeight = height - padding * 2;

    const points = validData.map(({ v, i }, idx) => {
      const x = validData.length === 1 ? width / 2 : (idx / (validData.length - 1)) * width;
      const y = padding + chartHeight - ((v - minValue) / range) * chartHeight;
      return { x, y, v, label: labels[i] ?? undefined };
    });

    const pathD = points.map((p, i) => (i === 0 ? `M ${p.x},${p.y}` : `L ${p.x},${p.y}`)).join(' ');

    const areaD = points.length > 1 ? `${pathD} L ${width},${height} L 0,${height} Z` : '';

    const lastValue = showLastValue && points.length > 0 ? points[points.length - 1].v : null;

    return { pathD, areaD, points, lastValue };
  }, [data, labels, width, height, showLastValue]);

  const strokeColor = trend === 'up' ? '#22c55e' : trend === 'down' ? '#ef4444' : color;

  const dots =
    showDots && points.length > 0
      ? points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={2}
            fill={color}
            opacity={i === points.length - 1 ? 1 : 0.5}
          />
        ))
      : [];

  const ariaLabel = trend
    ? `Trend ${trend === 'up' ? 'up' : trend === 'down' ? 'down' : 'neutral'}`
    : 'Sparkline chart';

  return (
    <div className="flex items-center gap-2 min-w-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="flex-1 min-w-0"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
      >
        {areaD && <path d={areaD} fill={strokeColor} fillOpacity={fillOpacity} />}
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {dots}
      </svg>
      {lastValue != null && (
        <span className="text-xs font-medium tabular-nums shrink-0" style={{ color: strokeColor }}>
          {formatValue(lastValue)}
        </span>
      )}
    </div>
  );
};
