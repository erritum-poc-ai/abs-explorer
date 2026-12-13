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

export function Chart(props: ChartProps) {
  const mode = props.mode ?? 'line';
  const [width, setWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const combined = mode === 'combined' ? combinedChartModel(props) : null;
  const chart = combined ?? chartModel(props);

  const points: PlottedPoint[] = combined ? combined.points : (chart?.segments.flat() ?? []);

  useEffect(() => {
    setSelectedIndex((current) => (current !== null && current >= points.length ? null : current));
  }, [points.length, mode]);

  if (!chart) return <Text>No observations in this range.</Text>;

  const scale = Math.min(width / chartWidth, displayHeight / chartHeight);
  const fontSize = Math.max(9, 12 * scale);
  const stroke = Math.max(1.5, 3 * scale);
  const dot = Math.max(3, 6 * scale);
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
        <Text style={styles.axisLabel}>{legend.leftAxis}</Text>
        {legend.rightAxis ? <Text style={styles.axisLabel}>{legend.rightAxis}</Text> : null}
      </View>
      <View
        accessible
        accessibilityLabel={chart.label}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={styles.plotOuter}
      >
        {scale > 0 && (
          <View style={{ width: chartWidth * scale, height: chartHeight * scale }}>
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
                  <Text
                    numberOfLines={1}
                    style={{
                      position: 'absolute',
                      left: 0,
                      width: 52 * scale,
                      top: y * scale - fontSize / 2,
                      textAlign: 'right',
                      color: colours.muted,
                      fontSize,
                    }}
                  >
                    {label}
                  </Text>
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
                  {combined.bars.map((bar) => (
                    <View
                      key={bar.period}
                      style={{
                        position: 'absolute',
                        left: (bar.x - bar.width / 2) * scale,
                        top: bar.y * scale,
                        width: Math.max(bar.width * scale, 1),
                        height: Math.max(bar.height * scale, 1),
                        backgroundColor: colours.bar,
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
                <View
                  style={{
                    position: 'absolute',
                    left: selected.x * scale - 5,
                    top: selected.y * scale - 5,
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: colours.primaryDark,
                  }}
                />
              )}
              <View
                style={{
                  position: 'absolute',
                  left: plotLeft * scale,
                  right: (chartWidth - plotRight) * scale,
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
                accessibilityLabel={formatPointSummary(point, props.unit, mode)}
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
            ? `Selected point (${activeIndex + 1} of ${points.length}): ${formatPointSummary(selected, props.unit, mode)}`
            : `No point selected. Tap a plotted point or use Previous/Next point to inspect ${points.length} observations.`}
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
    borderColor: '#a7bbb2',
    backgroundColor: colours.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: { opacity: 0.45 },
  stepButtonText: { color: colours.primaryDark, fontSize: 13, fontWeight: '700' },
});
