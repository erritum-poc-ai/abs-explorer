import { TourTarget } from './TourTarget';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import dataflows from '../../../packages/core/src/abs-dataflows.json';
import {
  observationsCsv,
  selectRange,
  trustedAbsUrl,
  yearValidationError,
} from '../../../packages/core/src/domain';
import {
  loadAvailability,
  loadSeries,
  loadStructure,
  seriesKey,
  type DataflowEntry,
  type LiveFetch,
  type LiveSeries,
  type LiveStructure,
} from '../../../packages/core/src/live-abs';
import { Chart } from './Chart';
import { CompareView } from './CompareView';
import {
  compareBlocker,
  compareLabels,
  compareLimit,
  compareSelections,
  type CompareLine,
} from './compare-model';
import {
  choiceOrder,
  dimensionChoices,
  headlineCode,
  technicalDimensions,
  type DatasetItem,
} from './dataset-results';
import { downloadCsv } from './csv-download';
import { PeriodPicker } from './PeriodPicker';
import { colours as c, focusRing } from './tokens';

type LoadedSeries = { url: string; key: string; retrievedAt: string; series: LiveSeries };

export const liveDataflows = dataflows as unknown as DataflowEntry[];

// Requests go only to the ABS Data API URLs built in live-abs.ts; no cookies or referrer.
const fetcher: LiveFetch = (url, init) => {
  const parsed = new URL(url);
  if (parsed.origin !== 'https://data.api.abs.gov.au' || !parsed.pathname.startsWith('/rest/')) {
    throw new Error('Blocked untrusted ABS API URL');
  }
  return fetch(parsed.href, {
    ...init,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
};

const label = (value: string) => value.split(': ').slice(1).join(': ') || value;
const decimalsOf = (series: Pick<LiveSeries, 'observations'>) =>
  Math.min(
    3,
    Math.max(0, ...series.observations.map((item) => item.valueText.split('.')[1]?.length ?? 0)),
  );
const unitOf = (series: LiveSeries) => {
  const multiplier = label(series.multiplier);
  return (
    (label(series.unit) || 'Value') +
    (multiplier && multiplier !== 'Units' ? ` (${multiplier})` : '')
  );
};
const compareLine = (
  key: string,
  selection: Record<string, string>,
  url: string,
  series: LiveSeries,
): CompareLine => ({
  key,
  selection,
  url,
  unit: unitOf(series),
  frequency: series.frequency,
  observations: series.observations,
});
const format = (value: number | null, decimals: number) =>
  value === null
    ? 'Not available'
    : new Intl.NumberFormat('en-AU', { maximumFractionDigits: decimals }).format(value);

function SmallButton({
  text,
  onPress,
  disabled = false,
  accessibilityLabel,
}: {
  text: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => [
        styles.button,
        (state as typeof state & { focused?: boolean }).focused && focusRing,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text style={[styles.buttonText, disabled && styles.buttonDisabledText]}>{text}</Text>
    </Pressable>
  );
}

type Load = { status: 'idle' | 'loading' | 'error'; message?: string };
const failure = (error: unknown) => (error instanceof Error ? error.message : 'Failed');

/**
 * One ABS dataflow. It opens on a headline series (the first featured series for reviewed
 * dataflows), then lets the user change one filter at a time. After each change, later
 * filters keep their value if ABS still has data for it, otherwise move to the headline value,
 * and the chart reloads.
 */
export function DatasetView({
  item: { flow: headFlow, name, featured, versions },
  initialFlowId,
  initialFilters,
  initialCompare,
  onOpenFeatured,
  onChange,
}: {
  item: DatasetItem;
  /** A version of a yearly family to open instead of the newest. */
  initialFlowId?: string | null;
  /** Values to choose first (from a search match or a shared link), where ABS has data. */
  initialFilters?: Readonly<Record<string, string>>;
  /** Compared series keys from a shared link (`KEY,KEY`); unknown codes are ignored. */
  initialCompare?: string | null;
  onOpenFeatured: (id: string) => void;
  /** Called with the dataflow, full selection and compared keys when they change, for the URL. */
  onChange?: (flowId: string, selection: Record<string, string>, compare: string[]) => void;
}) {
  const [flow, setFlow] = useState<DataflowEntry>(
    () => versions.find((version) => version.flow[0] === initialFlowId)?.flow ?? headFlow,
  );
  const [structure, setStructure] = useState<LiveStructure | null>(null);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const [series, setSeries] = useState<LoadedSeries | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'idle' });
  const [showTable, setShowTable] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [compare, setCompare] = useState<CompareLine[]>([]);
  const [compareStatus, setCompareStatus] = useState('');
  // Keys for the URL; a shared link's keys are kept until its series have loaded.
  const compareKeys = useRef<string[]>(
    (initialCompare ?? '').split(',').filter(Boolean).slice(0, compareLimit),
  );
  // Ignore responses that arrive after the user has moved on.
  const request = useRef(0);
  // Starting filters apply to the version first opened, not to one chosen later.
  const startFlow = useRef(flow);

  async function walk(
    nextStructure: LiveStructure,
    fixed: Record<string, string>,
    preferred: Record<string, string>,
    knownOptions: Record<string, string[]>,
    id: number,
  ) {
    const picked = { ...fixed };
    const nextOptions = { ...knownOptions };
    for (const dimension of choiceOrder(nextStructure.dimensions)) {
      if (picked[dimension.id]) continue;
      setLoad({ status: 'loading', message: `Checking which ${dimension.name} values have data…` });
      const availability = await loadAvailability(flow, nextStructure, picked, fetcher);
      if (id !== request.current) return;
      const codes = dimensionChoices(dimension, availability.codes[dimension.id]).map(
        (code) => code.id,
      );
      const code = headlineCode(dimension, codes, preferred[dimension.id]);
      if (!code)
        throw new Error('ABS has no monthly, quarterly or annual data for this combination');
      nextOptions[dimension.id] = codes;
      picked[dimension.id] = code;
    }
    setOptions(nextOptions);
    setSelection(picked);
    onChange?.(flow[0], picked, compareKeys.current);
    setLoad({ status: 'loading', message: 'Loading the series from ABS…' });
    const key = seriesKey(nextStructure, picked);
    const loaded = await loadSeries(flow, key, fetcher);
    if (id !== request.current) return;
    setSeries({ ...loaded, key, retrievedAt: new Date().toISOString() });
    setLoad({ status: 'idle' });
  }

  useEffect(() => {
    const id = ++request.current;
    setLoad({ status: 'loading', message: 'Loading dataset structure from ABS…' });
    loadStructure(flow, fetcher)
      .then((nextStructure) => {
        if (id !== request.current) return;
        setStructure(nextStructure);
        if (flow === startFlow.current && initialCompare) void loadCompare(nextStructure);
        const reviewed = featured.find(
          ({ dataflow }) => dataflow === `ABS:${flow[0]}(${flow[1]})`,
        )?.dimensions;
        const preferred = { ...reviewed, ...(flow === startFlow.current ? initialFilters : {}) };
        return walk(nextStructure, {}, preferred, {}, id);
      })
      .catch((error: unknown) => {
        if (id === request.current) setLoad({ status: 'error', message: failure(error) });
      });
    return () => {
      request.current++;
    };
    // Load once per dataflow version. `featured` and the filters come from the module-level
    // dataset list and the first render; the view is remounted (keyed by ID) for another dataset.
  }, [flow, featured]);

  function updateCompare(next: CompareLine[]) {
    setCompare(next);
    compareKeys.current = next.map(({ key }) => key);
    onChange?.(flow[0], selection, compareKeys.current);
  }

  // Series from a shared comparison link load alongside the headline series.
  async function loadCompare(nextStructure: LiveStructure) {
    const selections = compareSelections(initialCompare ?? null, nextStructure.dimensions);
    if (!selections.length) return;
    setCompareStatus(`Loading ${selections.length} compared series from ABS…`);
    const results = await Promise.allSettled(
      selections.map(async (picked) => {
        const key = seriesKey(nextStructure, picked);
        const loaded = await loadSeries(flow, key, fetcher);
        return compareLine(key, picked, loaded.url, loaded.series);
      }),
    );
    const lines: CompareLine[] = [];
    for (const result of results)
      if (result.status === 'fulfilled' && !compareBlocker(lines, result.value))
        lines.push(result.value);
    setCompare(lines);
    compareKeys.current = lines.map(({ key }) => key);
    setCompareStatus(
      lines.length < selections.length
        ? `${selections.length - lines.length} compared series could not be loaded from ABS.`
        : '',
    );
  }

  function chooseVersion(id: string) {
    const next = versions.find((version) => version.flow[0] === id)?.flow;
    if (!next || next === flow) return;
    setCompare([]);
    compareKeys.current = [];
    setCompareStatus('');
    setStructure(null);
    setSeries(null);
    setOptions({});
    setSelection({});
    setFlow(next);
  }

  function choose(dimensionId: string, code: string) {
    if (!structure || !code || code === selection[dimensionId]) return;
    const order = choiceOrder(structure.dimensions);
    const index = order.findIndex(({ id }) => id === dimensionId);
    // Keep earlier choices and their options; later ones are rechecked, keeping their value
    // where ABS still has data for it.
    const earlier = order.slice(0, index).map(({ id }) => id);
    const fixed = Object.fromEntries(earlier.map((id) => [id, selection[id]]));
    fixed[dimensionId] = code;
    const knownOptions = Object.fromEntries(
      [...earlier, dimensionId].map((id) => [id, options[id] ?? []]),
    );
    const id = ++request.current;
    setSelection({ ...selection, [dimensionId]: code });
    walk(structure, fixed, selection, knownOptions, id).catch((error: unknown) => {
      if (id === request.current) setLoad({ status: 'error', message: failure(error) });
    });
  }

  const reviewedMatch = series
    ? featured.find(
        (definition) =>
          definition.seriesKey === series.key &&
          definition.dataflow === `ABS:${flow[0]}(${flow[1]})`,
      )
    : undefined;
  const dimensions = structure ? choiceOrder(structure.dimensions) : [];
  const fixedDimensions = dimensions.filter(({ id }) => (options[id]?.length ?? 0) === 1);
  const filters = dimensions.filter(
    ({ id }) => (options[id]?.length ?? 0) > 1 && !technicalDimensions.has(id),
  );
  const technical = dimensions.filter(
    ({ id }) => (options[id]?.length ?? 0) > 1 && technicalDimensions.has(id),
  );
  const candidate =
    series && load.status === 'idle'
      ? compareLine(series.key, selection, series.url, series.series)
      : null;
  const blocker = candidate ? compareBlocker(compare, candidate) : null;
  const labels = structure ? compareLabels(compare, structure.dimensions) : [];
  const codeName = (dimensionId: string, code: string | undefined) =>
    structure?.dimensions.find(({ id }) => id === dimensionId)?.codes.find(({ id }) => id === code)
      ?.name ?? code;
  const picker = (dimension: LiveStructure['dimensions'][number]) => (
    <View key={dimension.id} style={styles.field}>
      <Text style={styles.fieldLabel}>{dimension.name.toUpperCase()}</Text>
      <Picker
        accessibilityLabel={dimension.name}
        enabled={load.status !== 'loading'}
        selectedValue={selection[dimension.id] ?? ''}
        onValueChange={(value) => choose(dimension.id, String(value))}
        style={styles.picker}
      >
        {dimensionChoices(dimension, options[dimension.id]).map((code) => (
          <Picker.Item key={code.id} label={code.name} value={code.id} />
        ))}
      </Picker>
    </View>
  );

  return (
    <View style={styles.section}>
      <Text style={styles.kicker}>
        {featured.length
          ? 'REVIEWED DATASET · OTHER SERIES LIVE FROM ABS'
          : 'LIVE FROM ABS · NOT REVIEWED'}
      </Text>
      <Text accessibilityRole="header" style={styles.title}>
        {name}
      </Text>
      <Text style={styles.rowMeta}>
        Dataflow ABS:{flow[0]}({flow[1]})
      </Text>
      {versions.length > 1 && (
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>VERSION</Text>
          <Picker
            accessibilityLabel="Dataset version"
            enabled={load.status !== 'loading'}
            selectedValue={flow[0]}
            onValueChange={(value) => chooseVersion(String(value))}
            style={styles.picker}
          >
            {versions.map((version, index) => (
              <Picker.Item
                key={version.flow[0]}
                label={index ? version.label : `${version.label} (newest)`}
                value={version.flow[0]}
              />
            ))}
          </Picker>
          <Text style={styles.muted}>
            ABS publishes this dataset once per set of boundaries. The newest is shown first.
          </Text>
        </View>
      )}
      {featured.length > 0 && (
        <View style={styles.group}>
          <Text style={styles.fieldLabel}>REVIEWED SERIES WITH SAVED DATA</Text>
          <View style={styles.pager}>
            {featured.map((definition) => (
              <SmallButton
                key={definition.id}
                text={definition.title}
                accessibilityLabel={`Open reviewed series ${definition.title}`}
                onPress={() => onOpenFeatured(definition.id)}
              />
            ))}
          </View>
        </View>
      )}
      <Text style={styles.muted}>
        Change the filters to see any series in this dataset. Only values with data are offered.
        Series load live from the ABS Data API and have not been reviewed for this app; check the
        ABS source before relying on them.
      </Text>
      {filters.length > 0 && (
        <TourTarget id="live-dataset" style={styles.filterTarget}>
          {filters.map(picker)}
        </TourTarget>
      )}
      {fixedDimensions.length > 0 && (
        <Text style={styles.muted}>
          {fixedDimensions
            .map(({ id, name }) => `${name}: ${codeName(id, selection[id])}`)
            .join(' · ')}
        </Text>
      )}
      {technical.length > 0 && (
        <>
          <SmallButton
            text={
              showMore
                ? 'Hide more options'
                : `More options (${technical.map(({ id }) => codeName(id, selection[id])).join(', ')})`
            }
            onPress={() => setShowMore(!showMore)}
          />
          {showMore && technical.map(picker)}
        </>
      )}
      {load.status !== 'idle' &&
        (() => {
          const statusNote = (
            <Text
              accessibilityRole={load.status === 'error' ? 'alert' : undefined}
              accessibilityLiveRegion="polite"
              style={load.status === 'error' ? styles.error : styles.muted}
            >
              {load.status === 'error'
                ? `Could not load from ABS: ${load.message}. Try other filter values or try again later.`
                : load.message}
            </Text>
          );
          const withCompare = !candidate ? (
            <TourTarget id="compare">{statusNote}</TourTarget>
          ) : (
            statusNote
          );
          return filters.length === 0 ? (
            <TourTarget id="live-dataset">{withCompare}</TourTarget>
          ) : (
            withCompare
          );
        })()}
      {series && load.status !== 'error' && (
        <>
          {reviewedMatch && (
            <SmallButton
              text={`This is the reviewed series “${reviewedMatch.title}”. Open it with saved data →`}
              onPress={() => onOpenFeatured(reviewedMatch.id)}
            />
          )}
          <LiveSeriesView
            key={series.url}
            flow={flow}
            loaded={series}
            showTable={showTable}
            toggleTable={() => setShowTable(!showTable)}
          />
        </>
      )}
      {candidate && (
        <TourTarget id="compare" style={styles.compareTarget}>
          <View style={styles.group}>
            <SmallButton
              text={`Add to comparison (${compare.length} of ${compareLimit})`}
              disabled={blocker !== null}
              onPress={() => updateCompare([...compare, candidate])}
            />
            {blocker && compare.length > 0 && <Text style={styles.muted}>{blocker}</Text>}
          </View>
        </TourTarget>
      )}
      {compareStatus !== '' && (
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          {compareStatus}
        </Text>
      )}
      {compare.length > 0 && (
        <CompareView
          dataflow={`ABS:${flow[0]}(${flow[1]})`}
          lines={compare}
          labels={labels}
          decimals={Math.max(
            0,
            ...compare.map((line) => decimalsOf({ observations: line.observations })),
          )}
          onRemove={(key) => updateCompare(compare.filter((line) => line.key !== key))}
          onClear={() => updateCompare([])}
        />
      )}
    </View>
  );
}

function LiveSeriesView({
  flow,
  loaded: { url, key, retrievedAt, series },
  showTable,
  toggleTable,
}: {
  flow: DataflowEntry;
  loaded: LoadedSeries;
  showTable: boolean;
  toggleTable: () => void;
}) {
  const decimals = decimalsOf(series);
  const unit = unitOf(series);
  const values = series.observations.filter((item) => item.value !== null);
  const latest = values.at(-1);
  const first = series.observations[0].period;
  const last = series.observations.at(-1)!.period;
  const safeUrl = trustedAbsUrl(url);
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(last);
  const [range, setRange] = useState([first, last]);
  const annual = series.frequency === 'annual';
  const observations = annual
    ? selectRange(series.observations, range[0], range[1])
    : series.observations;
  const validYears =
    !yearValidationError(from, first, last) && !yearValidationError(to, first, last);
  const yearPicker = (label: 'From' | 'To', yearText: string, change: (value: string) => void) => (
    <PeriodPicker
      label={label}
      value={yearText}
      yearText={yearText}
      showYearErrors={false}
      first={first}
      last={last}
      frequency="annual"
      onYearTextChange={change}
      onChange={change}
      onPeriodChange={change}
    />
  );
  const dataflow = `ABS:${flow[0]}(${flow[1]})`;
  function exportCsv() {
    const csv = observationsCsv(
      { requestUrl: url, dataflow, seriesKey: key, retrievedAt, observations: series.observations },
      observations,
      unit,
      'Live ABS data; not reviewed. Coverage before the first returned period is unknown and ABS data may be revised.',
    );
    downloadCsv(csv, `${flow[0]}-${key}-observations.csv`);
  }
  return (
    <View style={styles.result}>
      <Text style={styles.kicker}>LIVE ABS DATA · NOT REVIEWED</Text>
      <Text style={styles.rowTitle}>{Object.values(series.dimensions).map(label).join(' · ')}</Text>
      <Text style={styles.big}>
        {format(latest?.value ?? null, decimals)} <Text style={styles.muted}>{unit}</Text>
      </Text>
      <Text style={styles.muted}>
        Latest {latest?.period} · {series.frequency} · {series.observations.length} observations
        from {first} to {last}
      </Text>
      {annual && first !== last && (
        <View style={styles.group}>
          <View style={styles.pager}>
            {yearPicker('From', from, setFrom)}
            {yearPicker('To', to, setTo)}
          </View>
          {validYears && from > to && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              From year must not be after To year.
            </Text>
          )}
          <View style={styles.pager}>
            <SmallButton
              text="Apply year range"
              disabled={!validYears || from > to}
              onPress={() => setRange([from, to])}
            />
            <SmallButton
              text="Reset year range"
              onPress={() => {
                setFrom(first);
                setTo(last);
                setRange([first, last]);
              }}
            />
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            Showing {range[0]} to {range[1]}.
          </Text>
        </View>
      )}
      {observations.length === 0 ? (
        <Text style={styles.muted}>No observations in this range.</Text>
      ) : (
        <Chart
          observations={observations}
          frequency={series.frequency}
          unit={unit}
          mode="line"
          decimals={decimals}
        />
      )}
      <Text style={styles.muted}>
        Source: Australian Bureau of Statistics, dataflow ABS:{flow[0]}({flow[1]}), loaded live just
        now. Values may be revised; this series has not been reviewed for this app.
      </Text>
      <View style={styles.pager}>
        <SmallButton
          text={showTable ? 'Hide data table' : 'Show data table'}
          onPress={toggleTable}
        />
        {Platform.OS === 'web' && observations.length > 0 && (
          <SmallButton text="Download live series CSV" onPress={exportCsv} />
        )}
        {safeUrl && (
          <SmallButton
            text="View source API request ↗"
            onPress={() => void Linking.openURL(safeUrl)}
          />
        )}
      </View>
      {showTable &&
        [...observations].reverse().map((item) => (
          <View
            key={item.period}
            style={styles.tableRow}
            accessible
            accessibilityLabel={`${item.period}: ${format(item.value, decimals)} ${unit}. ${item.status || 'No status flag'}`}
          >
            <Text style={styles.tableCell}>{item.period}</Text>
            <Text style={styles.tableCell}>{format(item.value, decimals)}</Text>
            <Text style={styles.tableFlag}>
              {[label(item.status), label(item.comment)].filter(Boolean).join(' · ') || '—'}
            </Text>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 12,
    gap: 12,
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
  },
  group: { gap: 8 },
  filterTarget: { maxWidth: 538, width: '100%' },
  compareTarget: { alignSelf: 'flex-start' },
  kicker: { color: c.amber, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: c.ink, fontSize: 26, fontWeight: '700', lineHeight: 34 },
  muted: { color: c.muted, fontSize: 14, lineHeight: 22 },
  error: { color: c.error, fontSize: 14, lineHeight: 22 },
  rowTitle: { color: c.ink, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  rowMeta: { color: c.muted, fontSize: 12, marginTop: 2 },
  pager: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  button: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 10,
    borderColor: c.primary,
    borderWidth: 1,
    backgroundColor: c.surface,
  },
  buttonText: { color: c.primary, fontWeight: '700', fontSize: 14 },
  buttonDisabled: { borderColor: c.control, backgroundColor: c.pale },
  buttonDisabledText: { color: c.muted },
  field: { gap: 4, maxWidth: 520 },
  fieldLabel: { color: c.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  picker: {
    minHeight: 48,
    color: c.ink,
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 8,
  },
  result: { gap: 10, marginTop: 12 },
  big: { color: c.ink, fontSize: 30, fontWeight: '700' },
  tableRow: {
    flexDirection: 'row',
    gap: 12,
    borderBottomColor: c.border,
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  tableCell: { color: c.ink, fontSize: 14, minWidth: 90 },
  tableFlag: { color: c.muted, fontSize: 13, flex: 1 },
});
