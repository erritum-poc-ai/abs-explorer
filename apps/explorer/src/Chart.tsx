import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from 'react-native';
import {
  axisFontSize,
  chartAxisLegend,
  chartHeight,
  chartModel,
  combinedChartModel,
  formatChange,
  formatChartNumber,
  formatPointSummary,
  nativeTargetSize,
  nearestPointIndex,
  nextSelectedPointIndex,
  periodLabelY,
  type ChartNavKey,
  type ChartProps,
  type PlottedPoint,
} from './chart-model';
import { colours, focusRing } from './tokens';

const navKeys = new Set<ChartNavKey>(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape']);
const plotTop = 30;
const plotBottom = 236;
// Match react-native-web's Text font so axis labels are not drawn in the browser serif default.
const svgFont =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

type WebPressableState = PressableStateCallbackType & { focused?: boolean };

export function Chart(props: ChartProps) {
  const mode = props.mode ?? 'line';
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);
  const layoutProps = { ...props, width: measuredWidth || undefined };
  const combined = mode === 'combined' ? combinedChartModel(layoutProps) : null;
  const chart = combined ?? chartModel(layoutProps);

  const points: PlottedPoint[] = combined ? combined.points : (chart?.segments.flat() ?? []);

  useEffect(() => {
    setSelectedIndex((current) => (current !== null && current >= points.length ? null : current));
    setHoverIndex(null);
  }, [points.length, mode]);

  if (!chart) return <Text>No observations in this range.</Text>;

  const activeIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < points.length
      ? selectedIndex
      : null;
  const selected = activeIndex === null ? null : (points.at(activeIndex) ?? null);
  // Hover previews a point without moving the pinned (keyboard or clicked) selection.
  const highlighted =
    hoverIndex !== null && hoverIndex < points.length ? points[hoverIndex] : selected;
  const legend = chartAxisLegend(props.unit, mode);
  const { plotLeft, plotRight, width } = chart;

  function step(key: ChartNavKey) {
    setHoverIndex(null);
    setSelectedIndex((current) => nextSelectedPointIndex(current, points.length, key));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!navKeys.has(event.key as ChartNavKey)) return;
    event.preventDefault();
    step(event.key as ChartNavKey);
  }

  function pointerIndex(event: React.MouseEvent<SVGRectElement>) {
    const svg = event.currentTarget.ownerSVGElement;
    const bounds = svg?.getBoundingClientRect();
    if (!bounds?.width) return null;
    return nearestPointIndex(points, ((event.clientX - bounds.left) * width) / bounds.width);
  }

  const tooltip = highlighted
    ? [
        highlighted.period,
        `${formatChartNumber(highlighted.value, props.decimals)} ${props.unit}`,
        ...(combined && highlighted.percent !== undefined
          ? [`${formatChange(highlighted.percent)} vs previous`]
          : []),
      ].join(' · ')
    : '';
  const tooltipWidth = Math.min(width - 8, tooltip.length * 7 + 20);
  const tooltipX = highlighted
    ? Math.min(Math.max(highlighted.x - tooltipWidth / 2, 4), width - tooltipWidth - 4)
    : 0;

  return (
    <View style={styles.container}>
      <View style={styles.axisHeader}>
        <View style={styles.legendItem}>
          {combined ? (
            <View style={styles.barSwatch} />
          ) : (
            <View style={styles.lineSwatch}>
              <View style={styles.lineSwatchDot} />
            </View>
          )}
          <Text style={styles.axisLabel}>{legend.leftAxis}</Text>
        </View>
        {legend.rightAxis ? (
          <View style={styles.legendItem}>
            <View style={styles.lineSwatch}>
              <View style={styles.lineSwatchDot} />
            </View>
            <Text style={styles.axisLabel}>{legend.rightAxis}</Text>
          </View>
        ) : null}
      </View>
      <View
        accessible
        accessibilityLabel={chart.label}
        onLayout={({ nativeEvent }) => setMeasuredWidth(Math.round(nativeEvent.layout.width))}
      >
        <div
          role="region"
          tabIndex={0}
          aria-label={`${legend.modeDescription} Use Left, Right, Home, End, and Escape keys to inspect ${points.length} plotted points.`}
          onKeyDown={handleKeyDown}
          onFocus={(event) => setFocusVisible(event.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocusVisible(false)}
          style={{
            borderRadius: 8,
            outline: focusVisible ? `3px solid ${colours.focus}` : 'none',
            outlineOffset: 4,
          }}
        >
          <svg
            aria-hidden="true"
            width="100%"
            height={chartHeight}
            viewBox={`0 0 ${width} ${chartHeight}`}
            style={{ display: 'block', overflow: 'visible', fontFamily: svgFont }}
          >
            {chart.ticks.map(({ y, label }) => (
              <React.Fragment key={y}>
                <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke={colours.border} />
                <text
                  x={combined ? plotRight + 8 : plotLeft - 10}
                  y={y + 4}
                  textAnchor={combined ? 'start' : 'end'}
                  fill={colours.muted}
                  fontSize={axisFontSize}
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
                    x={plotLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    fill={colours.muted}
                    fontSize={axisFontSize}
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
                    fill={bar.period === highlighted?.period ? colours.barSelected : colours.bar}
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
                  r={3.5}
                  fill={colours.primary}
                  stroke={colours.surface}
                  strokeWidth={1.5}
                />
              ) : (
                <React.Fragment key={segment[0].period}>
                  {combined && (
                    // A light halo keeps the line distinct where it crosses bars.
                    <polyline
                      points={segment.map(({ x, y }) => `${x},${y}`).join(' ')}
                      fill="none"
                      stroke={colours.surface}
                      strokeWidth={6}
                      strokeLinejoin="round"
                    />
                  )}
                  <polyline
                    points={segment.map(({ x, y }) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke={colours.primary}
                    strokeWidth={3}
                    strokeLinejoin="round"
                  />
                </React.Fragment>
              ),
            )}
            {selected && highlighted !== selected && (
              <circle
                cx={selected.x}
                cy={selected.y}
                r={5}
                fill={colours.surface}
                stroke={colours.primaryDark}
                strokeWidth={2.5}
                pointerEvents="none"
              />
            )}
            {highlighted && (
              <g pointerEvents="none">
                <line
                  x1={highlighted.x}
                  y1={plotTop}
                  x2={highlighted.x}
                  y2={plotBottom}
                  stroke={colours.primaryDark}
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <circle
                  cx={highlighted.x}
                  cy={highlighted.y}
                  r={6}
                  fill={colours.primaryDark}
                  stroke={colours.surface}
                  strokeWidth={2}
                />
                <rect
                  x={tooltipX}
                  y={-2}
                  width={tooltipWidth}
                  height={22}
                  rx={6}
                  fill={colours.primaryDark}
                />
                <text
                  x={tooltipX + tooltipWidth / 2}
                  y={13}
                  textAnchor="middle"
                  fill={colours.surface}
                  fontSize={12}
                  fontWeight={700}
                >
                  {tooltip}
                </text>
              </g>
            )}
            <text x={plotLeft} y={periodLabelY} fill={colours.muted} fontSize={axisFontSize}>
              {chart.start}
            </text>
            <text
              x={plotRight}
              y={periodLabelY}
              textAnchor="end"
              fill={colours.muted}
              fontSize={axisFontSize}
            >
              {chart.end}
            </text>
            {points.length > 0 && (
              // One plot-wide target snaps to the nearest point instead of tiny per-point circles.
              <rect
                x={plotLeft - 8}
                y={0}
                width={plotRight - plotLeft + 16}
                height={plotBottom}
                fill="transparent"
                style={{ cursor: 'crosshair', touchAction: 'pan-y' }}
                onPointerMove={(event) => setHoverIndex(pointerIndex(event))}
                onPointerLeave={() => setHoverIndex(null)}
                onClick={(event) => {
                  const index = pointerIndex(event);
                  setHoverIndex(null);
                  if (index !== null) setSelectedIndex(index);
                }}
              />
            )}
          </svg>
        </div>
      </View>
      <View style={styles.summaryPanel}>
        <Text accessibilityLiveRegion="polite" style={styles.summaryText}>
          {selected && activeIndex !== null
            ? `Selected point (${activeIndex + 1} of ${points.length}): ${formatPointSummary(selected, props.unit, mode, props.decimals)}`
            : `No point selected. Hover or click the chart, or focus it and use the Left and Right arrow keys (Home, End and Escape also work), or Previous/Next point to inspect ${points.length} plotted observations.`}
        </Text>
        {points.length > 0 && (
          <View style={styles.controls}>
            <StepButton
              label="Previous point"
              text="← Previous point"
              disabled={activeIndex === 0}
              onPress={() => step('ArrowLeft')}
            />
            <StepButton
              label="Next point"
              text="Next point →"
              disabled={activeIndex === points.length - 1}
              onPress={() => step('ArrowRight')}
            />
            <StepButton
              label="Clear selected point"
              text="Clear"
              disabled={activeIndex === null}
              onPress={() => step('Escape')}
            />
          </View>
        )}
      </View>
    </View>
  );
}

function StepButton({
  label,
  text,
  disabled,
  onPress,
}: {
  label: string;
  text: string;
  disabled: boolean;
  onPress: () => void;
}) {
  // Disabled buttons stay in place so the controls never shift while navigating.
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => [
        styles.stepButton,
        (state as WebPressableState).focused && focusRing,
        disabled && styles.stepButtonDisabled,
      ]}
    >
      <Text style={[styles.stepButtonText, disabled && styles.stepButtonTextDisabled]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  axisHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barSwatch: { width: 12, height: 14, backgroundColor: colours.bar, borderRadius: 2 },
  lineSwatch: {
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: colours.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineSwatchDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colours.primary },
  axisLabel: { color: colours.ink, fontSize: 13, fontWeight: '600' },
  summaryPanel: {
    backgroundColor: colours.pale,
    borderColor: colours.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  summaryText: { color: colours.ink, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepButton: {
    minHeight: nativeTargetSize,
    minWidth: nativeTargetSize,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colours.control,
    backgroundColor: colours.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: { borderColor: colours.border, backgroundColor: colours.pale },
  stepButtonText: { color: colours.primaryDark, fontSize: 14, fontWeight: '700' },
  stepButtonTextDisabled: { color: colours.muted },
});
