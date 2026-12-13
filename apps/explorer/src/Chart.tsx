import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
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
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const combined = props.mode === 'combined' ? combinedChartModel(props) : null;
  const chart = combined ?? chartModel(props);
  if (!chart) return <Text>No observations in this range.</Text>;

  const scale = Math.min(width / chartWidth, displayHeight / chartHeight);
  const fontSize = Math.max(9, 12 * scale);
  const stroke = Math.max(1.5, 3 * scale);
  const dot = Math.max(3, 6 * scale);

  return (
    <View
      accessible
      accessibilityLabel={chart.label}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height: displayHeight, alignItems: 'center', justifyContent: 'center' }}
    >
      {scale > 0 && (
        <View
          importantForAccessibility="no-hide-descendants"
          style={{ width: chartWidth * scale, height: chartHeight * scale }}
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
          {combined?.points.map((point) => (
            <Pressable
              key={point.period}
              accessibilityLabel={`${point.period}: ${point.value} ${props.unit}${point.percent === undefined ? '' : `, change ${point.percent.toFixed(1)} per cent`}`}
              onPress={() => setSelected(point.period)}
              style={{
                position: 'absolute',
                left: point.x * scale - 10,
                top: point.y * scale - 10,
                width: 20,
                height: 20,
              }}
            />
          ))}
          {combined && selected && (
            <Text
              style={{
                position: 'absolute',
                left: plotLeft * scale,
                top: 4,
                color: colours.ink,
                fontSize,
                fontWeight: '700',
                backgroundColor: colours.surface,
              }}
            >
              {(() => {
                const point = combined.points.find((item) => item.period === selected)!;
                return `${point.period}: ${point.value} ${props.unit}${point.percent === undefined ? '' : ` (${point.percent > 0 ? '+' : ''}${point.percent.toFixed(1)}%)`}`;
              })()}
            </Text>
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
      )}
    </View>
  );
}
