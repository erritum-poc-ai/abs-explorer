import React, { useState } from 'react';
import { Text, View } from 'react-native';
import {
  chartHeight,
  chartModel,
  chartWidth,
  combinedChartModel,
  displayHeight,
  periodLabelY,
  plotLeft,
  plotRight,
  type ChartProps,
} from './chart-model';
import { colours } from './tokens';

export function Chart(props: ChartProps) {
  const [hover, setHover] = useState<string | null>(null);
  const combined = props.mode === 'combined' ? combinedChartModel(props) : null;
  const chart = combined ?? chartModel(props);
  if (!chart) return <Text>No observations in this range.</Text>;
  const selected = combined?.points.find((point) => point.period === hover);

  return (
    <View accessible accessibilityLabel={chart.label}>
      <svg
        aria-hidden="true"
        width="100%"
        height={displayHeight}
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
      >
        {chart.ticks.map(({ y, label }) => (
          <React.Fragment key={y}>
            <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke={colours.border} />
            <text
              x={combined ? plotRight + 8 : 48}
              y={y + 4}
              textAnchor={combined ? 'start' : 'end'}
              fill={colours.muted}
              fontSize={12}
            >
              {label}
            </text>
          </React.Fragment>
        ))}
        {combined && (
          <>
            <line
              x1={plotLeft}
              y1={combined.zeroY}
              x2={plotRight}
              y2={combined.zeroY}
              stroke={colours.muted}
            />
            {combined.changeTicks.map(({ y, label }) => (
              <text
                key={label}
                x={48}
                y={y + 4}
                textAnchor="end"
                fill={colours.muted}
                fontSize={12}
              >
                {label}
              </text>
            ))}
            {combined.bars.map((bar) => (
              <rect
                key={bar.period}
                x={bar.x - bar.width / 2}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                fill={colours.bar}
              />
            ))}
          </>
        )}
        {chart.segments.map((segment) =>
          segment.length === 1 ? (
            <circle
              key={segment[0].period}
              cx={segment[0].x}
              cy={segment[0].y}
              r={3}
              fill={colours.primary}
            />
          ) : (
            <polyline
              key={segment[0].period}
              points={segment.map(({ x, y }) => `${x},${y}`).join(' ')}
              fill="none"
              stroke={colours.primary}
              strokeWidth={3}
              strokeLinejoin="round"
            />
          ),
        )}
        {combined?.points.map((point) => (
          <circle
            key={point.period}
            cx={point.x}
            cy={point.y}
            r={10}
            fill="transparent"
            onMouseEnter={() => setHover(point.period)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {combined && selected && (
          <g pointerEvents="none">
            <circle cx={selected.x} cy={selected.y} r={5} fill={colours.primaryDark} />
            <rect
              x={Math.min(Math.max(selected.x - 90, plotLeft), plotRight - 180)}
              y={Math.max(selected.y - 58, 6)}
              width={180}
              height={42}
              rx={6}
              fill={colours.surface}
              stroke={colours.border}
            />
            <text
              x={Math.min(Math.max(selected.x - 90, plotLeft), plotRight - 180) + 10}
              y={Math.max(selected.y - 58, 6) + 17}
              fill={colours.ink}
              fontSize={12}
              fontWeight={700}
            >
              {selected.period}: {selected.value} {props.unit}
            </text>
            <text
              x={Math.min(Math.max(selected.x - 90, plotLeft), plotRight - 180) + 10}
              y={Math.max(selected.y - 58, 6) + 34}
              fill={colours.muted}
              fontSize={12}
            >
              {selected.percent === undefined
                ? 'First point in this segment'
                : `Change: ${selected.percent > 0 ? '+' : ''}${selected.percent.toFixed(1)}%`}
            </text>
          </g>
        )}
        <text x={plotLeft} y={periodLabelY} fill={colours.muted} fontSize={12}>
          {chart.start}
        </text>
        <text x={plotRight} y={periodLabelY} textAnchor="end" fill={colours.muted} fontSize={12}>
          {chart.end}
        </text>
      </svg>
    </View>
  );
}
