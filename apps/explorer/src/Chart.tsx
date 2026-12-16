import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  axisFontSize,
  chartAxisLegend,
  chartHeight,
  chartModel,
  combinedChartModel,
  displayHeight,
  formatPointSummary,
  nativeTargetSize,
  nextSelectedPointIndex,
  periodLabelY,
  type ChartNavKey,
  type ChartProps,
  type PlottedPoint,
} from './chart-model';
import { colours } from './tokens';

// Draw at the measured width so axis text keeps a readable size on narrow screens.
const scale = displayHeight / chartHeight;

export function Chart(props: ChartProps) {
  const mode = props.mode ?? 'line';
  const [width, setWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const layoutProps = { ...props, width: width ? width / scale : undefined };
  const combined = mode === 'combined' ? combinedChartModel(layoutProps) : null;
  const chart = combined ?? chartModel(layoutProps);

  const points: PlottedPoint[] = combined ? combined.points : (chart?.segments.flat() ?? []);

  useEffect(() => {
    setSelectedIndex((current) => (current !== null && current >= points.length ? null : current));
  }, [points.length, mode]);

  if (!chart) return <Text>No observations in this range.</Text>;

  const fontSize = axisFontSize * scale;
  const stroke = 3 * scale;
  const dot = 6 * scale;
  const { plotLeft, plotRight } = chart;
  const axisText = (y: number, label: string, side: 'left' | 'right') => (
    <Text
      key={`${side}-${label}`}
      numberOfLines={1}
      style={{
        position: 'absolute',
        top: y * scale - fontSize / 2 - 1,
        color: colours.muted,
        fontSize,
        ...(side === 'left'
          ? { left: 0, width: (plotLeft - 8) * scale, textAlign: 'right' as const }
          : { left: (plotRight + 8) * scale, width: (chart.width - plotRight - 8) * scale }),
      }}
    >
      {label}
    </Text>
  );
  const activeIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < points.length
      ? selectedIndex
      : null;
  const selected = activeIndex === null ? null : (points.at(activeIndex) ?? null);
  const legend = chartAxisLegend(props.unit, mode);

  function step(key: ChartNavKey) {
    setSelectedIndex((current) => nextSelectedPointIndex(current, points.length, key));
  }

  return (
    <View style={styles.container}>
      <View style={styles.axisHeader}>
        <View style={styles.legendItem}>
          <View style={combined ? styles.barSwatch : styles.lineSwatch} />
          <Text style={styles.axisLabel}>{legend.leftAxis}</Text>
        </View>
        {legend.rightAxis ? (
          <View style={styles.legendItem}>
            <View style={styles.lineSwatch} />
            <Text style={styles.axisLabel}>{legend.rightAxis}</Text>
          </View>
        ) : null}
      </View>
      <View
        accessible
        accessibilityLabel={chart.label}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={styles.plotOuter}
      >
        {width > 0 && (
          <View style={{ width: chart.width * scale, height: chartHeight * scale }}>
            <View
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              style={StyleSheet.absoluteFill}
            >
              {chart.ticks.map(({ y, label }) => (
                <React.Fragment key={y}>
                  <View
                    style={{
                      position: 'absolute',
                      left: plotLeft * scale,
                      top: y * scale,
                      width: (plotRight - plotLeft) * scale,
                      height: 1,
                      backgroundColor: colours.border,
                    }}
                  />
                  {axisText(y, label, combined ? 'right' : 'left')}
                </React.Fragment>
              ))}
              {combined && (
                <>
                  <View
                    style={{
                      position: 'absolute',
                      left: plotLeft * scale,
                      top: combined.zeroY * scale,
                      width: (plotRight - plotLeft) * scale,
                      height: 1,
                      backgroundColor: colours.muted,
                    }}
                  />
                  {combined.changeTicks.map(({ y, label }) => axisText(y, label, 'left'))}
                  {combined.bars.map((bar) => (
                    <View
                      key={bar.period}
                      style={{
                        position: 'absolute',
                        left: (bar.x - bar.width / 2) * scale,
                        top: bar.y * scale,
                        width: Math.max(bar.width * scale, 1),
                        height: Math.max(bar.height * scale, 1),
                        backgroundColor:
                          bar.period === selected?.period ? colours.barSelected : colours.bar,
                      }}
                    />
                  ))}
                </>
              )}
              {chart.segments.flatMap((segment) =>
                segment.map((point, index) => {
                  const previous = segment[index - 1];
                  if (!previous) {
                    return segment.length === 1 ? (
                      <View
                        key={point.period}
                        style={{
                          position: 'absolute',
                          left: point.x * scale - dot / 2,
                          top: point.y * scale - dot / 2,
                          width: dot,
                          height: dot,
                          borderRadius: dot / 2,
                          backgroundColor: colours.primary,
                        }}
                      />
                    ) : null;
                  }
                  const length = Math.hypot(point.x - previous.x, point.y - previous.y) * scale;
                  const angle = Math.atan2(point.y - previous.y, point.x - previous.x);
                  return (
                    <View
                      key={point.period}
                      style={{
                        position: 'absolute',
                        left: ((point.x + previous.x) / 2) * scale - (length + stroke) / 2,
                        top: ((point.y + previous.y) / 2) * scale - stroke / 2,
                        width: length + stroke,
                        height: stroke,
                        borderRadius: stroke / 2,
                        backgroundColor: colours.primary,
                        transform: [{ rotate: `${angle}rad` }],
                      }}
                    />
                  );
                }),
              )}
              {selected && (
                <>
                  <View
                    style={{
                      position: 'absolute',
                      left: selected.x * scale - 0.75,
                      top: 30 * scale,
                      width: 1.5,
                      height: 206 * scale,
                      backgroundColor: colours.primaryDark,
                    }}
                  />
                  <View
                    style={{
                      position: 'absolute',
                      left: selected.x * scale - 6,
                      top: selected.y * scale - 6,
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      borderWidth: 2,
                      borderColor: colours.surface,
                      backgroundColor: colours.primaryDark,
                    }}
                  />
                </>
              )}
              <View
                style={{
                  position: 'absolute',
                  left: plotLeft * scale,
                  right: (chart.width - plotRight) * scale,
                  top: periodLabelY * scale - fontSize,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ color: colours.muted, fontSize }}>{chart.start}</Text>
                <Text style={{ color: colours.muted, fontSize }}>{chart.end}</Text>
              </View>
            </View>
            {points.map((point, index) => (
              <Pressable
                key={point.period}
                accessibilityRole="button"
                accessibilityLabel={formatPointSummary(point, props.unit, mode, props.decimals)}
                accessibilityState={{ selected: activeIndex === index }}
                onPress={() => setSelectedIndex(index)}
                style={{
                  position: 'absolute',
                  left: point.x * scale - nativeTargetSize / 2,
                  top: point.y * scale - nativeTargetSize / 2,
                  width: nativeTargetSize,
                  height: nativeTargetSize,
                }}
              />
            ))}
          </View>
        )}
      </View>
      <View style={styles.summaryPanel}>
        <Text accessibilityLiveRegion="polite" style={styles.summaryText}>
          {selected && activeIndex !== null
            ? `Selected point (${activeIndex + 1} of ${points.length}): ${formatPointSummary(selected, props.unit, mode, props.decimals)}`
            : `No point selected. Tap a plotted point or use Previous/Next point to inspect ${points.length} observations.`}
        </Text>
        {points.length > 0 && (
          <View style={styles.controls}>
            <StepButton
              label="Previous point"
              disabled={activeIndex === 0}
              onPress={() => step('ArrowLeft')}
            />
            <StepButton
              label="Next point"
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
  text = label,
  disabled,
  onPress,
}: {
  label: string;
  text?: string;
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
      style={[styles.stepButton, disabled && styles.stepButtonDisabled]}
    >
      <Text style={[styles.stepButtonText, disabled && styles.stepButtonTextDisabled]}>{text}</Text>
    </Pressable>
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
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barSwatch: { width: 12, height: 14, backgroundColor: colours.bar, borderRadius: 2 },
  lineSwatch: { width: 22, height: 3, borderRadius: 2, backgroundColor: colours.primary },
  axisLabel: { color: colours.ink, fontSize: 13, fontWeight: '600' },
  plotOuter: { height: displayHeight, alignItems: 'center', justifyContent: 'center' },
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
    borderColor: colours.control,
    backgroundColor: colours.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: { borderColor: colours.border, backgroundColor: colours.pale },
  stepButtonText: { color: colours.primaryDark, fontSize: 13, fontWeight: '700' },
  stepButtonTextDisabled: { color: colours.muted },
});
