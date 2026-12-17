import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { chartHeight, displayHeight, axisFontSize, periodLabelY } from './chart-model';
import {
  breakdownCsv,
  breakdownRows,
  compareChartModel,
  compareColours,
  compareLimit,
  type CompareLine,
} from './compare-model';
import { downloadCsv } from './csv-download';
import { colours as c, focusRing } from './tokens';

const scale = displayHeight / chartHeight;
const format = (value: number | null | undefined, decimals: number) =>
  value === null || value === undefined
    ? '—'
    : new Intl.NumberFormat('en-AU', { maximumFractionDigits: decimals }).format(value);

function Button({
  text,
  onPress,
  accessibilityLabel,
}: {
  text: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={(state) => [
        styles.button,
        (state as typeof state & { focused?: boolean }).focused && focusRing,
      ]}
    >
      <Text style={styles.buttonText}>{text}</Text>
    </Pressable>
  );
}

/** Up to five series from one dataset on a shared chart, with a period-by-series table. */
export function CompareView({
  dataflow,
  lines,
  labels,
  decimals,
  onRemove,
  onClear,
}: {
  dataflow: string;
  lines: readonly CompareLine[];
  labels: readonly string[];
  decimals: number;
  onRemove: (key: string) => void;
  onClear: () => void;
}) {
  const [showTable, setShowTable] = useState(false);
  const unit = lines[0]?.unit ?? '';
  return (
    <View style={styles.section}>
      <Text style={styles.kicker}>COMPARISON · LIVE ABS DATA · NOT REVIEWED</Text>
      <Text accessibilityRole="header" style={styles.title}>
        Comparing {lines.length} of {compareLimit} series
      </Text>
      <Text style={styles.muted}>
        {lines.length < 2
          ? 'Change the filters above and choose “Add to comparison” to add another line.'
          : `All lines use one scale, in ${unit}.`}
      </Text>
      <View style={styles.legend}>
        {lines.map((line, index) => (
          <View key={line.key} style={styles.legendRow}>
            <View
              style={[styles.swatch, { backgroundColor: compareColours[index] }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.legendText}>
              {index + 1}. {labels[index]}
            </Text>
            <Button
              text="Remove"
              accessibilityLabel={`Remove ${labels[index]} from the comparison`}
              onPress={() => onRemove(line.key)}
            />
          </View>
        ))}
      </View>
      {lines.length > 1 && <CompareChart lines={lines} labels={labels} unit={unit} />}
      <View style={styles.row}>
        <Button
          text={showTable ? 'Hide breakdown table' : 'Show breakdown table'}
          onPress={() => setShowTable(!showTable)}
        />
        {Platform.OS === 'web' && (
          <Button
            text="Download comparison CSV"
            onPress={() =>
              downloadCsv(
                breakdownCsv(dataflow, lines, labels),
                `${dataflow.replace(/[^A-Za-z0-9_-]+/g, '-')}-comparison.csv`,
              )
            }
          />
        )}
        <Button text="Clear comparison" onPress={onClear} />
      </View>
      {showTable && (
        <BreakdownTable lines={lines} labels={labels} decimals={decimals} unit={unit} />
      )}
    </View>
  );
}

function BreakdownTable({
  lines,
  labels,
  decimals,
  unit,
}: {
  lines: readonly CompareLine[];
  labels: readonly string[];
  decimals: number;
  unit: string;
}) {
  const rows = breakdownRows(lines).reverse();
  return (
    <ScrollView horizontal focusable accessibilityLabel="Breakdown table, newest period first">
      <View>
        <View style={[styles.tableRow, styles.tableHead]}>
          <Text style={[styles.periodCell, styles.headText]}>Period</Text>
          {labels.map((label, index) => (
            <Text key={lines[index].key} style={[styles.valueCell, styles.headText]}>
              {index + 1}. {label}
            </Text>
          ))}
        </View>
        {rows.map(({ period, values }) => (
          <View
            key={period}
            accessible
            accessibilityLabel={`${period}: ${values
              .map((item, index) => `${labels[index]} ${format(item?.value, decimals)}`)
              .join('; ')} ${unit}`}
            style={styles.tableRow}
          >
            <Text style={styles.periodCell}>{period}</Text>
            {values.map((item, index) => (
              <Text key={lines[index].key} style={styles.valueCell}>
                {format(item?.value, decimals)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function CompareChart({
  lines,
  labels,
  unit,
}: {
  lines: readonly CompareLine[];
  labels: readonly string[];
  unit: string;
}) {
  const [width, setWidth] = useState(0);
  const chart = compareChartModel(lines, width ? width / scale : undefined);
  if (!chart) return <Text style={styles.muted}>No observations to compare.</Text>;
  const fontSize = axisFontSize * scale;
  const stroke = 3 * scale;
  const dot = 6 * scale;
  return (
    <View
      accessible
      accessibilityLabel={`Line chart comparing ${lines.length} series, ${chart.start} to ${chart.end}, in ${unit}: ${labels.join(', ')}. Every value is in the breakdown table.`}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={styles.plotOuter}
    >
      {width > 0 && (
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ width: chart.width * scale, height: chartHeight * scale }}
        >
          {chart.ticks.map(({ y, label }) => (
            <React.Fragment key={y}>
              <View
                style={{
                  position: 'absolute',
                  left: chart.plotLeft * scale,
                  top: y * scale,
                  width: (chart.plotRight - chart.plotLeft) * scale,
                  height: 1,
                  backgroundColor: c.border,
                }}
              />
              <Text
                numberOfLines={1}
                style={{
                  position: 'absolute',
                  top: y * scale - fontSize / 2 - 1,
                  left: 0,
                  width: (chart.plotLeft - 8) * scale,
                  textAlign: 'right',
                  color: c.muted,
                  fontSize,
                }}
              >
                {label}
              </Text>
            </React.Fragment>
          ))}
          {chart.lines.flatMap((segments, line) =>
            segments.flatMap((segment) =>
              segment.map((point, index) => {
                const colour = compareColours[line];
                const previous = segment[index - 1];
                if (!previous)
                  return segment.length === 1 ? (
                    <View
                      key={`${line}-${point.period}`}
                      style={{
                        position: 'absolute',
                        left: point.x * scale - dot / 2,
                        top: point.y * scale - dot / 2,
                        width: dot,
                        height: dot,
                        borderRadius: dot / 2,
                        backgroundColor: colour,
                      }}
                    />
                  ) : null;
                const length = Math.hypot(point.x - previous.x, point.y - previous.y) * scale;
                const angle = Math.atan2(point.y - previous.y, point.x - previous.x);
                return (
                  <View
                    key={`${line}-${point.period}`}
                    style={{
                      position: 'absolute',
                      left: ((point.x + previous.x) / 2) * scale - (length + stroke) / 2,
                      top: ((point.y + previous.y) / 2) * scale - stroke / 2,
                      width: length + stroke,
                      height: stroke,
                      borderRadius: stroke / 2,
                      backgroundColor: colour,
                      transform: [{ rotate: `${angle}rad` }],
                    }}
                  />
                );
              }),
            ),
          )}
          {/* Number each line at its last point, so lines are told apart without colour. */}
          {chart.lines.map((segments, line) => {
            const end = segments.at(-1)?.at(-1);
            return end ? (
              <Text
                key={`label-${line}`}
                style={{
                  position: 'absolute',
                  left: end.x * scale + 4,
                  top: end.y * scale - fontSize / 2 - 1,
                  color: compareColours[line],
                  fontSize,
                  fontWeight: '800',
                }}
              >
                {line + 1}
              </Text>
            ) : null;
          })}
          <View
            style={{
              position: 'absolute',
              left: chart.plotLeft * scale,
              right: (chart.width - chart.plotRight) * scale,
              top: periodLabelY * scale - fontSize,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ color: c.muted, fontSize }}>{chart.start}</Text>
            <Text style={{ color: c.muted, fontSize }}>{chart.end}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 16,
    gap: 10,
    padding: 16,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 12,
    backgroundColor: c.surface,
  },
  kicker: { color: c.amber, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: c.ink, fontSize: 20, fontWeight: '700' },
  muted: { color: c.muted, fontSize: 14, lineHeight: 22 },
  legend: { gap: 6 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  swatch: { width: 22, height: 4, borderRadius: 2 },
  legendText: { color: c.ink, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 10,
    borderColor: c.primary,
    borderWidth: 1,
    backgroundColor: c.surface,
  },
  buttonText: { color: c.primary, fontWeight: '700', fontSize: 14 },
  plotOuter: { height: displayHeight, alignItems: 'center', justifyContent: 'center' },
  tableRow: {
    flexDirection: 'row',
    borderBottomColor: c.border,
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  tableHead: { borderBottomColor: c.control },
  headText: { fontWeight: '700' },
  periodCell: { color: c.ink, fontSize: 14, width: 90 },
  valueCell: { color: c.ink, fontSize: 14, width: 150, paddingRight: 12, textAlign: 'right' },
});
