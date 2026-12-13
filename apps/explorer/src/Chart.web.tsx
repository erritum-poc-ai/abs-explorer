import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  chartAxisLegend,
  chartHeight,
  chartModel,
  chartWidth,
  combinedChartModel,
  displayHeight,
  formatPointSummary,
  nativeTargetSize,
  nextSelectedPointIndex,
  periodLabelY,
  plotLeft,
  plotRight,
  type ChartNavKey,
  type ChartProps,
  type PlottedPoint,
} from './chart-model';
import { colours } from './tokens';

const navKeys = new Set<ChartNavKey>(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape']);

export function Chart(props: ChartProps) {
  const mode = props.mode ?? 'line';
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const combined = mode === 'combined' ? combinedChartModel(props) : null;
  const chart = combined ?? chartModel(props);

  const points: PlottedPoint[] = combined ? combined.points : (chart?.segments.flat() ?? []);

  useEffect(() => {
    setSelectedIndex((current) => (current !== null && current >= points.length ? null : current));
  }, [points.length, mode]);

  if (!chart) return <Text>No observations in this range.</Text>;

  const activeIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < points.length
      ? selectedIndex
      : null;
  const selected = activeIndex === null ? null : (points.at(activeIndex) ?? null);
  const legend = chartAxisLegend(props.unit, mode);

  function step(key: ChartNavKey) {
    setSelectedIndex((current) => nextSelectedPointIndex(current, points.length, key));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!navKeys.has(event.key as ChartNavKey)) return;
    event.preventDefault();
    step(event.key as ChartNavKey);
  }

  return (
    <View style={styles.container}>
      <View style={styles.axisHeader}>
        <Text style={styles.axisLabel}>{legend.leftAxis}</Text>
        {legend.rightAxis ? <Text style={styles.axisLabel}>{legend.rightAxis}</Text> : null}
      </View>
      <View accessible accessibilityLabel={chart.label}>
        <div
          role="region"
          tabIndex={0}
          aria-label={`${legend.modeDescription} Use Left, Right, Home, End, and Escape keys to inspect ${points.length} plotted points.`}
          onKeyDown={handleKeyDown}
          style={{ outlineOffset: 4, borderRadius: 8 }}
        >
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
            {points.map((point, index) => (
              <circle
                key={point.period}
                cx={point.x}
                cy={point.y}
                r={10}
                fill="transparent"
                onMouseEnter={() => setSelectedIndex(index)}
                onClick={() => setSelectedIndex(index)}
              />
            ))}
            {selected && (
              <g pointerEvents="none">
                <line
                  x1={selected.x}
                  y1={24}
                  x2={selected.x}
                  y2={236}
                  stroke={colours.primaryDark}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <circle
                  cx={selected.x}
                  cy={selected.y}
                  r={5.5}
                  fill={colours.primaryDark}
                  stroke={colours.surface}
                  strokeWidth={2}
                />
              </g>
            )}
            <text x={plotLeft} y={periodLabelY} fill={colours.muted} fontSize={12}>
              {chart.start}
            </text>
            <text
              x={plotRight}
              y={periodLabelY}
              textAnchor="end"
              fill={colours.muted}
              fontSize={12}
            >
              {chart.end}
            </text>
          </svg>
        </div>
      </View>
      <View style={styles.summaryPanel}>
        <Text accessibilityLiveRegion="polite" style={styles.summaryText}>
          {selected && activeIndex !== null
            ? `Selected point (${activeIndex + 1} of ${points.length}): ${formatPointSummary(selected, props.unit, mode)}`
            : `No point selected. Use Left/Right arrow keys or Previous/Next point to inspect ${points.length} plotted observations.`}
        </Text>
        {points.length > 0 && (
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous point"
              accessibilityState={{ disabled: activeIndex === 0 }}
              disabled={activeIndex === 0}
              onPress={() => step('ArrowLeft')}
              style={[styles.stepButton, activeIndex === 0 && styles.stepButtonDisabled]}
            >
              <Text style={styles.stepButtonText}>Previous point</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next point"
              accessibilityState={{ disabled: activeIndex === points.length - 1 }}
              disabled={activeIndex === points.length - 1}
              onPress={() => step('ArrowRight')}
              style={[
                styles.stepButton,
                activeIndex === points.length - 1 && styles.stepButtonDisabled,
              ]}
            >
              <Text style={styles.stepButtonText}>Next point</Text>
            </Pressable>
            {activeIndex !== null && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear selected point"
                onPress={() => step('Escape')}
                style={styles.stepButton}
              >
                <Text style={styles.stepButtonText}>Clear</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  axisHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  axisLabel: { color: colours.muted, fontSize: 12, fontWeight: '600' },
  summaryPanel: {
    backgroundColor: colours.pale,
    borderColor: colours.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  summaryText: { color: colours.ink, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepButton: {
    minHeight: nativeTargetSize,
    minWidth: nativeTargetSize,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#a7bbb2',
    backgroundColor: colours.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: { opacity: 0.45 },
  stepButtonText: { color: colours.primaryDark, fontSize: 13, fontWeight: '700' },
});
