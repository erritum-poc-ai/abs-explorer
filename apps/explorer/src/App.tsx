import { useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Picker } from '@react-native-picker/picker';
import cpi from '../data/cpi.json';
import unemployment from '../data/unemployment-rate.json';
import participation from '../data/participation-rate.json';
import employment from '../data/employment-population-ratio.json';
import gdp from '../data/gross-domestic-product.json';
import {
  missingPeriods,
  observationsCsv,
  periodIndex,
  selectRange,
  trustedAbsUrl,
  yearValidationError,
  type Snapshot,
} from '../../../packages/core/src/domain';
import { seriesDefinitions } from '../../../packages/core/src/catalog';
import {
  catalogueSortOptions,
  latestDataPeriodEnds,
  type CatalogueSort,
} from './catalogue-results';
import { buildDatasets, datasetResults } from './dataset-results';
import { buildLabel, commitUrl, deployedCommit } from './build-info';
import { downloadCsv } from './csv-download';
import { latestObservation, movementSummary } from './series-summary';
import { Chart } from './Chart';
import { chartAxisDescription } from './chart-model';
import { generatedSnapshots } from './generated-snapshots';
import { DatasetView, liveDataflows } from './LiveDataset';
import { PeriodPicker } from './PeriodPicker';
import { colours as c, focusRing } from './tokens';

const snapshots: Record<string, Snapshot> = {
  '1.10001.10.50.Q': cpi,
  'unemployment-rate': unemployment,
  'participation-rate': participation,
  'employment-population-ratio': employment,
  'gross-domestic-product': gdp,
  ...generatedSnapshots,
};
const periodEnds = latestDataPeriodEnds(seriesDefinitions, snapshots);
// One catalogue entry per ABS dataflow; reviewed series are featured views of their dataflow.
const datasets = buildDatasets(liveDataflows, seriesDefinitions);
const format = (value: number | null, decimals: number) =>
  value === null
    ? 'Not available'
    : new Intl.NumberFormat('en-AU', { maximumFractionDigits: decimals }).format(value);
const sourceTerms =
  'https://www.abs.gov.au/website-privacy-copyright-and-disclaimer#copyright-and-creative-commons';

function initialView() {
  const params =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const requestedDataset = params.get('dataset');
  const dataset = datasets.find((item) => item.flow[0] === requestedDataset);
  const requested = params.get('series');
  const definition =
    seriesDefinitions.find((item) => item.id === requested) ?? seriesDefinitions[0];
  const snapshot = snapshots[definition.id];
  const first = snapshot.observations[0].period;
  const last = snapshot.observations.at(-1)!.period;
  const start = params.get('start') || first;
  const end = params.get('end') || last;
  const valid =
    periodIndex(start, definition.frequency) !== null &&
    periodIndex(end, definition.frequency) !== null &&
    start <= end &&
    start >= first &&
    end <= last;
  if (dataset && !requested)
    return {
      id: seriesDefinitions[0].id,
      dataset: dataset.flow[0],
      detail: false,
      start: cpi.observations[0].period,
      end: cpi.observations.at(-1)!.period,
      message: '',
    };
  if ((requested && requested !== definition.id) || !valid || (requestedDataset && !dataset))
    return {
      id: seriesDefinitions[0].id,
      dataset: null,
      detail: false,
      start: cpi.observations[0].period,
      end: cpi.observations.at(-1)!.period,
      message: 'That chart link is invalid or unavailable. Showing the catalogue instead.',
    };
  return {
    id: definition.id,
    dataset: null,
    detail: requested === definition.id,
    start,
    end,
    message: '',
  };
}

function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  selected,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      // Web toggle buttons use aria-pressed; aria-selected is not allowed on role="button".
      accessibilityState={
        selected === undefined || Platform.OS === 'web' ? { disabled } : { disabled, selected }
      }
      {...(Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : {})}
      disabled={disabled}
      onPress={onPress}
      style={(state) => [
        styles.button,
        secondary && styles.buttonSecondary,
        state.pressed && { opacity: 0.75 },
        (state as typeof state & { focused?: boolean }).focused && focusRing,
        // Keep disabled text readable (WCAG 1.4.3) instead of fading the whole control.
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          secondary && styles.buttonSecondaryText,
          disabled && styles.buttonDisabledText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Link({ label, url }: { label: string; url: string }) {
  const [failed, setFailed] = useState(false);
  const safeUrl = trustedAbsUrl(url);
  if (!safeUrl) {
    return (
      <Text accessibilityRole="alert" style={styles.bodyMuted}>
        {label} unavailable: the source address is not recognised.
      </Text>
    );
  }
  return (
    <View>
      <Text
        accessibilityRole="link"
        onPress={() => {
          setFailed(false);
          void Linking.openURL(safeUrl).catch(() => setFailed(true));
        }}
        style={styles.link}
      >
        {label} ↗
      </Text>
      {failed ? (
        <Text accessibilityRole="alert" style={styles.bodyMuted}>
          Could not open the source link. Please try again.
        </Text>
      ) : null}
    </View>
  );
}

export default function App() {
  const [initial] = useState(initialView);
  const [detail, setDetail] = useState(initial.detail);
  const [datasetId, setDatasetId] = useState<string | null>(initial.dataset);
  const [selectedId, setSelectedId] = useState(initial.id);
  const [query, setQuery] = useState('');
  const [catalogueSort, setCatalogueSort] = useState<CatalogueSort>('period-newest');
  const [cataloguePage, setCataloguePage] = useState(1);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [draftStart, setDraftStart] = useState(initial.start);
  const [draftEnd, setDraftEnd] = useState(initial.end);
  const [fromYearText, setFromYearText] = useState(initial.start.slice(0, 4));
  const [toYearText, setToYearText] = useState(initial.end.slice(0, 4));
  const [showYearErrors, setShowYearErrors] = useState(false);
  const [rangeError, setRangeError] = useState('');
  const [message, setMessage] = useState(initial.message);
  const [showTable, setShowTable] = useState(false);
  const [chartMode, setChartMode] = useState<'line' | 'combined'>('combined');
  const { width } = useWindowDimensions();
  const compact = width < 760;
  const definition = seriesDefinitions.find((item) => item.id === selectedId)!;
  const snapshot = snapshots[selectedId];
  const observations = snapshot.observations;
  const first = observations[0].period;
  const last = observations.at(-1)!.period;
  const latest = latestObservation(observations) ?? observations.at(-1)!;
  const movement = movementSummary(observations, definition.frequency);
  const signed = (value: number, decimals: number) =>
    `${value > 0 ? '+' : ''}${format(value, decimals)}`;
  const movementText = (item?: { difference: number; percent?: number }) =>
    item
      ? `${signed(item.difference, definition.decimals)} ${definition.unitCode === 'PCT' ? 'percentage points' : definition.unit}${item.percent === undefined || definition.unitCode === 'PCT' ? '' : ` (${signed(item.percent, 1)}%)`}`
      : 'Not available';
  const filtered = selectRange(observations, start, end);
  const flagged = observations.filter(
    (item) => item.status || item.comment || item.value === null,
  ).length;
  const missing = missingPeriods(observations, definition.frequency);
  const openDataset = datasetId ? datasets.find((item) => item.flow[0] === datasetId) : undefined;
  const catalogue = datasetResults(datasets, query, catalogueSort, periodEnds, cataloguePage);

  function changeQuery(value: string) {
    setQuery(value);
    setCataloguePage(1);
  }

  function changeSort(value: string | number) {
    const option = catalogueSortOptions.find((item) => item.value === value);
    if (!option || option.value === catalogueSort) return;
    setCatalogueSort(option.value);
    setCataloguePage(1);
  }

  function navigateDetail(show: boolean, nextStart = start, nextEnd = end, nextId = selectedId) {
    setDetail(show);
    setDatasetId(null);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.search = '';
      if (show) {
        url.searchParams.set('series', nextId);
        url.searchParams.set('start', nextStart);
        url.searchParams.set('end', nextEnd);
      }
      window.history.replaceState(null, '', url);
    }
  }

  function showDataset(id: string) {
    setDetail(false);
    setDatasetId(id);
    setMessage('');
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.search = '';
      url.searchParams.set('dataset', id);
      window.history.replaceState(null, '', url);
    }
  }

  function openSeries(id: string) {
    const points = snapshots[id].observations;
    const from = points[0].period;
    const to = points.at(-1)!.period;
    setSelectedId(id);
    setStart(from);
    setEnd(to);
    setDraftStart(from);
    setDraftEnd(to);
    setFromYearText(from.slice(0, 4));
    setToYearText(to.slice(0, 4));
    setShowYearErrors(false);
    setShowTable(false);
    setChartMode('combined');
    setMessage('');
    setRangeError('');
    navigateDetail(true, from, to, id);
  }

  function applyRange(nextStart: string, nextEnd: string) {
    if (
      periodIndex(nextStart, definition.frequency) === null ||
      periodIndex(nextEnd, definition.frequency) === null ||
      nextStart > nextEnd ||
      nextStart < first ||
      nextEnd > last
    ) {
      setRangeError(`Choose a start on or before the end, within ${first} to ${last}.`);
      return;
    }
    setStart(nextStart);
    setEnd(nextEnd);
    setDraftStart(nextStart);
    setDraftEnd(nextEnd);
    setFromYearText(nextStart.slice(0, 4));
    setToYearText(nextEnd.slice(0, 4));
    setShowYearErrors(false);
    setRangeError('');
    setMessage('');
    navigateDetail(true, nextStart, nextEnd);
  }

  function applyDraft() {
    setShowYearErrors(true);
    if (
      yearValidationError(fromYearText, first, last) ||
      yearValidationError(toYearText, first, last)
    ) {
      setRangeError('Correct the year fields below before applying the range.');
      return;
    }
    applyRange(draftStart, draftEnd);
  }

  function download() {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    downloadCsv(
      observationsCsv(snapshot, filtered, definition.unit),
      `abs-${definition.id === '1.10001.10.50.Q' ? 'cpi' : definition.id}-observations.csv`,
    );
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage('Chart link copied. It opens this series and range on the web.');
    } catch {
      setMessage('Could not copy automatically. Copy the address from your browser instead.');
    }
  }

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>▥</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brand}>STATISTICS EXPLORER</Text>
          <Text style={styles.brandSub}>A clearer view of Australian data</Text>
        </View>
        {!compact && <Text style={styles.headerNote}>An independent project · ABS data</Text>}
      </View>
      <View style={styles.layout}>
        {!compact && (
          <View style={styles.sidebar}>
            <Text style={styles.sidebarLabel}>EXPLORE</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                navigateDetail(false);
                setMessage('');
              }}
              style={styles.navActive}
            >
              <Text style={styles.navText}>⌕ Discover</Text>
            </Pressable>
            <View style={{ flex: 1 }} />
            <Text style={styles.sidebarLabel}>ABOUT THIS PROJECT</Text>
            <Text style={styles.sidebarCopy}>
              A small, independent explorer of official ABS data. Built for curiosity, not
              conclusions.
            </Text>
          </View>
        )}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.main, compact && styles.mainCompact]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.breadcrumb}>
            <Text style={styles.breadcrumbText}>
              EXPLORER / {openDataset ? 'DATASET' : detail ? 'SERIES DETAIL' : 'DISCOVER'}
            </Text>
          </View>
          {message ? (
            <View style={styles.notice}>
              <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
                {message}
              </Text>
            </View>
          ) : null}
          {openDataset ? (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  navigateDetail(false);
                  setMessage('');
                }}
                style={styles.back}
              >
                <Text style={styles.backText}>← Back to discover</Text>
              </Pressable>
              <DatasetView
                key={openDataset.flow[0]}
                item={openDataset}
                onOpenFeatured={openSeries}
              />
            </>
          ) : !detail ? (
            <>
              <Text style={styles.eyebrow}>THE DATA, IN CONTEXT</Text>
              <Text accessibilityRole="header" style={styles.headline}>
                Find the story in{compact ? ' ' : '\n'}the numbers.
              </Text>
              <Text style={styles.intro}>
                Explore Australian Bureau of Statistics data, understand what it measures, and see
                how it changes over time.
              </Text>
              <View style={styles.searchBox}>
                <Text style={styles.searchIcon}>⌕</Text>
                <TextInput
                  accessibilityLabel="Search statistics"
                  placeholder="Search datasets, e.g. CPI, retail or building"
                  placeholderTextColor={c.placeholder}
                  value={query}
                  onChangeText={changeQuery}
                  style={styles.searchInput}
                />
              </View>
              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionKicker}>YOUR STARTING POINT</Text>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Explore the catalogue
                  </Text>
                </View>
                <Text style={styles.count}>
                  {catalogue.total} {catalogue.total === 1 ? 'dataset' : 'datasets'}
                </Text>
              </View>
              <Text style={styles.bodyMuted}>
                Each statistic is an ABS dataset (dataflow) with monthly or quarterly data. Reviewed
                datasets show their reviewed series with saved data; every series in every dataset
                can be explored live from ABS.
              </Text>
              <View style={styles.catalogueControls}>
                <Text style={styles.factLabel}>SORT STATISTICS</Text>
                <Picker
                  accessibilityLabel="Sort statistics"
                  selectedValue={catalogueSort}
                  onValueChange={changeSort}
                  style={styles.cataloguePicker}
                >
                  {catalogueSortOptions.map((option) => (
                    <Picker.Item key={option.value} {...option} />
                  ))}
                </Picker>
                {catalogue.total > 0 && (
                  <View style={styles.cataloguePager}>
                    <Text accessibilityLiveRegion="polite" style={styles.bodyMuted}>
                      Page {catalogue.page} of {catalogue.pageCount} · Showing{' '}
                      {catalogue.offset + 1}–{catalogue.offset + catalogue.items.length} of{' '}
                      {catalogue.total}
                    </Text>
                    {catalogue.pageCount > 1 && (
                      <View style={styles.cataloguePager}>
                        <Button
                          label="Previous page"
                          secondary
                          disabled={catalogue.page === 1}
                          onPress={() => setCataloguePage(catalogue.page - 1)}
                        />
                        <Button
                          label="Next page"
                          secondary
                          disabled={catalogue.page === catalogue.pageCount}
                          onPress={() => setCataloguePage(catalogue.page + 1)}
                        />
                      </View>
                    )}
                  </View>
                )}
              </View>
              {catalogue.items.length ? (
                catalogue.items.map(({ flow, featured }) => (
                  <View key={flow[0]} style={styles.card}>
                    <View style={styles.cardTop}>
                      <Text style={styles.pill}>
                        {featured.length ? featured[0].topic : 'LIVE FROM ABS'}
                      </Text>
                      <Text style={featured.length ? styles.reviewedBadge : styles.liveBadge}>
                        {featured.length ? 'REVIEWED' : 'NOT REVIEWED'}
                      </Text>
                    </View>
                    <Text style={styles.cardTitle}>{flow[2]}</Text>
                    <Text style={styles.cardDescription}>
                      Dataflow ABS:{flow[0]}({flow[1]})
                      {featured.length
                        ? ` · ${featured.length} reviewed series with saved data`
                        : ' · series load live from ABS'}
                    </Text>
                    {featured.map((item) => {
                      const points = snapshots[item.id].observations;
                      const newest = latestObservation(points) ?? points.at(-1)!;
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityLabel={
                            item.id === '1.10001.10.50.Q'
                              ? 'Open Consumer Price Index, all groups, Australia'
                              : `Open ${item.title}`
                          }
                          accessibilityHint={item.cardDefinition}
                          onPress={() => openSeries(item.id)}
                          style={({ pressed }) => [styles.featured, pressed && { opacity: 0.8 }]}
                        >
                          <Text style={styles.featuredTitle}>{item.title}</Text>
                          <Text style={styles.cardDescription}>{item.subtitle}</Text>
                          {item.cardDefinition && (
                            <Text style={styles.cardDescription}>{item.cardDefinition}</Text>
                          )}
                          <View style={styles.facts}>
                            <View>
                              <Text style={styles.factLabel}>LATEST AVAILABLE</Text>
                              <Text style={styles.factValue}>
                                {format(newest.value, item.decimals)}{' '}
                                <Text style={styles.factUnit}>{item.unit}</Text>
                              </Text>
                              <Text style={styles.factSmall}>{newest.period}</Text>
                            </View>
                            <View>
                              <Text style={styles.factLabel}>RETURNED COVERAGE</Text>
                              <Text style={styles.factValueSmall}>
                                {points[0].period} – {newest.period}
                              </Text>
                              <Text style={styles.factSmall}>{item.frequency}</Text>
                            </View>
                          </View>
                          <Text style={styles.cardAction}>Explore this statistic →</Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Explore dataset ${flow[2]}`}
                      onPress={() => showDataset(flow[0])}
                      style={({ pressed }) => [styles.explore, pressed && { opacity: 0.8 }]}
                    >
                      <Text style={styles.exploreText}>
                        {featured.length
                          ? 'Explore every series in this dataset →'
                          : 'Explore this dataset →'}
                      </Text>
                    </Pressable>
                    <Text style={styles.sourceLine}>Source: Australian Bureau of Statistics</Text>
                  </View>
                ))
              ) : (
                <View style={styles.empty}>
                  <Text style={styles.cardTitle}>No matching statistics</Text>
                  <Text style={styles.bodyMuted}>
                    Try “CPI”, “unemployment”, “retail” or “building”. Only ABS datasets with
                    monthly or quarterly data are listed.
                  </Text>
                  <Button label="Clear search" secondary onPress={() => changeQuery('')} />
                </View>
              )}
              <View style={styles.infoBand}>
                <Text style={styles.infoTitle}>A note on coverage</Text>
                <Text style={styles.infoCopy}>
                  Reviewed series use validated snapshots. Other datasets load live from the ABS
                  Data API and are not reviewed. The ABS API is a beta service and may not contain
                  the latest release or every historical record.
                </Text>
              </View>
            </>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  navigateDetail(false);
                  setMessage('');
                }}
                style={styles.back}
              >
                <Text style={styles.backText}>← Back to discover</Text>
              </Pressable>
              <Text style={styles.eyebrow}>{definition.topic}</Text>
              <Text accessibilityRole="header" style={styles.detailTitle}>
                {definition.title}
              </Text>
              <Text style={styles.intro}>{definition.subtitle}</Text>
              <View style={styles.detailFacts}>
                <View style={styles.detailFact}>
                  <Text style={styles.factLabel}>LATEST AVAILABLE</Text>
                  <Text style={styles.bigNumber}>{format(latest.value, definition.decimals)}</Text>
                  <Text style={styles.factSmall}>
                    {definition.unit} · {latest.period}
                  </Text>
                </View>
                <View style={styles.detailFact}>
                  <Text style={styles.factLabel}>
                    {movement?.previous && movement.previous.periodsAgo > 1
                      ? 'CHANGE SINCE PREVIOUS AVAILABLE'
                      : 'PERIOD CHANGE'}
                  </Text>
                  <Text style={styles.metaValue}>{movementText(movement?.previous)}</Text>
                  <Text style={styles.factSmall}>
                    vs {movement?.previous?.observation.period ?? 'no earlier value'}
                  </Text>
                </View>
                <View style={styles.detailFact}>
                  <Text style={styles.factLabel}>ANNUAL CHANGE</Text>
                  <Text style={styles.metaValue}>{movementText(movement?.annual)}</Text>
                  <Text style={styles.factSmall}>
                    vs {movement?.annual?.observation.period ?? 'same period a year earlier'}
                  </Text>
                </View>
                <View style={styles.detailFact}>
                  <Text style={styles.factLabel}>RETURNED COVERAGE</Text>
                  <Text style={styles.metaValue}>
                    {first} – {last}
                  </Text>
                  <Text style={styles.factSmall}>{definition.frequency} observations</Text>
                </View>
                {latest.attributes.BASE_PERIOD ? (
                  <View style={styles.detailFact}>
                    <Text style={styles.factLabel}>REFERENCE BASE</Text>
                    <Text style={styles.metaValue}>
                      {latest.attributes.BASE_PERIOD.split(': ').slice(1).join(': ')}
                    </Text>
                    <Text style={styles.factSmall}>Index numbers</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.infoBand}>
                <Text accessibilityRole="header" style={styles.infoTitle}>
                  Reading this data
                </Text>
                <Text style={styles.infoCopy}>
                  Latest reference period: {latest.period} · {definition.unit} ·{' '}
                  {definition.frequency}. This is the period the data covers, not the date ABS
                  published it. ABS values can be revised; this page shows the last validated
                  snapshot, retrieved{' '}
                  {new Date(snapshot.retrievedAt).toLocaleDateString('en-AU', {
                    timeZone: 'Australia/Sydney',
                  })}
                  .
                </Text>
                <Link label="ABS release and definitions" url={definition.sourcePage} />
                <Link label="View source API request" url={snapshot.requestUrl} />
              </View>
              <View style={styles.chartCard}>
                <View style={styles.chartHeading}>
                  <View>
                    <Text style={styles.sectionKicker}>THE LONG VIEW</Text>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>
                      How it has changed
                    </Text>
                    <Text style={styles.bodyMuted}>
                      {definition.unit} · {definition.frequency} · {chartAxisDescription(filtered)}
                    </Text>
                  </View>
                  <Text style={styles.chartBadge}>ABS</Text>
                </View>
                <View style={styles.rangeHeader}>
                  <Text style={styles.rangeTitle}>Choose a time range</Text>
                  <Button
                    label="Full returned range"
                    secondary
                    onPress={() => applyRange(first, last)}
                  />
                </View>
                <Text style={styles.rangeHelp}>
                  Type or select a year, then choose a{' '}
                  {definition.frequency === 'monthly' ? 'month' : 'quarter'} for each end of the
                  range. Available: {first} to {last}.
                </Text>
                {/* Keep year suggestions above the chart so they receive pointer events. */}
                <View style={styles.rangeRow}>
                  <PeriodPicker
                    label="From"
                    value={draftStart}
                    yearText={fromYearText}
                    showYearErrors={showYearErrors}
                    first={first}
                    last={last}
                    frequency={definition.frequency}
                    onYearTextChange={(value) => {
                      setFromYearText(value);
                      setRangeError('');
                    }}
                    onChange={(value) => {
                      setDraftStart(value);
                      setFromYearText(value.slice(0, 4));
                      setRangeError('');
                    }}
                    onPeriodChange={(value) => {
                      setDraftStart(value);
                      setRangeError('');
                    }}
                  />
                  <PeriodPicker
                    label="To"
                    value={draftEnd}
                    yearText={toYearText}
                    showYearErrors={showYearErrors}
                    first={first}
                    last={last}
                    frequency={definition.frequency}
                    onYearTextChange={(value) => {
                      setToYearText(value);
                      setRangeError('');
                    }}
                    onChange={(value) => {
                      setDraftEnd(value);
                      setToYearText(value.slice(0, 4));
                      setRangeError('');
                    }}
                    onPeriodChange={(value) => {
                      setDraftEnd(value);
                      setRangeError('');
                    }}
                  />
                  <Button label="Apply range" onPress={applyDraft} />
                </View>
                {rangeError ? (
                  <Text
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={styles.rangeError}
                  >
                    {rangeError} The chart has not changed.
                  </Text>
                ) : null}
                <Text accessibilityLiveRegion="polite" style={styles.rangeHelp}>
                  Showing: {start} to {end}
                </Text>
                <View accessibilityLabel="Chart display mode" style={styles.cataloguePager}>
                  <Button
                    label="Combined chart"
                    secondary={chartMode !== 'combined'}
                    selected={chartMode === 'combined'}
                    onPress={() => setChartMode('combined')}
                  />
                  <Button
                    label="Line chart"
                    secondary={chartMode !== 'line'}
                    selected={chartMode === 'line'}
                    onPress={() => setChartMode('line')}
                  />
                </View>
                <Chart
                  observations={filtered}
                  frequency={definition.frequency}
                  unit={definition.unit}
                  mode={chartMode}
                  decimals={definition.decimals}
                />
                <Text style={styles.chartCaption}>
                  Source: Australian Bureau of Statistics, dataflow {snapshot.dataflow}. Lines do
                  not bridge missing or flagged observations. {filtered.length} observations shown.
                  Displayed values are rounded to {definition.decimals} decimal{' '}
                  {definition.decimals === 1 ? 'place' : 'places'}; CSV retains source precision.
                </Text>
                <View style={styles.actions}>
                  <Button
                    label={showTable ? 'Hide data table' : 'Show data table'}
                    secondary
                    onPress={() => setShowTable(!showTable)}
                  />
                  {Platform.OS === 'web' && (
                    <>
                      <Button label="Download CSV" secondary onPress={download} />
                      <Button
                        label="Copy chart link"
                        secondary
                        onPress={() => {
                          void copyLink();
                        }}
                      />
                    </>
                  )}
                </View>
                {showTable && (
                  <View style={styles.table}>
                    <Text accessibilityRole="header" style={styles.tableTitle}>
                      Observations in selected range
                    </Text>
                    <Text style={styles.bodyMuted}>
                      Period · {definition.unit} · status / comment
                    </Text>
                    {filtered.length === 0 ? (
                      <Text style={styles.bodyMuted}>No observations in this range.</Text>
                    ) : (
                      filtered.map((item) => (
                        <View
                          key={item.period}
                          style={styles.tableRow}
                          accessible
                          accessibilityLabel={`${item.period}: ${format(item.value, definition.decimals)} ${definition.unit}. ${item.status || 'No status flag'}. ${item.comment}`}
                        >
                          <Text style={styles.tablePeriod}>{item.period}</Text>
                          <Text style={styles.tableValue}>
                            {format(item.value, definition.decimals)}
                          </Text>
                          <Text style={styles.tableFlag}>
                            {[item.status, item.comment].filter(Boolean).join(' · ') || '—'}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                )}
              </View>
              <View style={styles.infoBand}>
                <Text accessibilityRole="header" style={styles.infoTitle}>
                  Coverage & data quality
                </Text>
                <Text style={styles.infoCopy}>
                  The API returned {observations.length} observations from {first} to {last}.
                  Earlier availability is unknown; this is not a claim about when records began.{' '}
                  {missing} missing {definition.frequency === 'monthly' ? 'months' : 'quarters'}{' '}
                  within the returned range; {flagged} observations have a status, comment or
                  missing value. Flags are shown in the table; flagged values are not connected on
                  the chart. Values may be revised. The ABS API is beta and may not be up to date.
                </Text>
                <Text style={styles.infoCopy}>
                  Snapshot retrieved{' '}
                  {new Date(snapshot.retrievedAt).toLocaleString('en-AU', {
                    timeZone: 'Australia/Sydney',
                    timeZoneName: 'short',
                  })}
                  . Refresh requires a new app build.
                </Text>
              </View>
              <View style={styles.metadata}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  About this series
                </Text>
                <Text style={styles.bodyMuted}>{definition.explanation}</Text>
                <Text style={styles.metadataLine}>
                  Dataflow: {snapshot.dataflow} · Series key: {snapshot.seriesKey}
                </Text>
                {Object.entries(snapshot.dimensions).map(([name, value]) => (
                  <Text key={name} style={styles.metadataLine}>
                    {name}: {value}
                  </Text>
                ))}
                <Text style={styles.metadataLine}>
                  Unit: {latest.attributes.UNIT_MEASURE} · Multiplier:{' '}
                  {latest.attributes.UNIT_MULT || 'not supplied in this extract'}
                </Text>
                <Link label="ABS release and definitions" url={definition.sourcePage} />
                <Link label="View source API request" url={snapshot.requestUrl} />
              </View>
            </>
          )}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Data: Australian Bureau of Statistics. This independent project is not affiliated with
              or endorsed by the ABS.
            </Text>
            <Link label="ABS copyright and attribution" url={sourceTerms} />
            {deployedCommit && Platform.OS === 'web' ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="View deployed commit on GitHub"
                onPress={() => void Linking.openURL(commitUrl()!)}
              >
                <Text style={[styles.footerText, styles.versionLink]}>{buildLabel()}</Text>
              </Pressable>
            ) : (
              <Text style={styles.footerText}>{buildLabel()}</Text>
            )}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  header: {
    minHeight: 76,
    paddingHorizontal: 24,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderColor: c.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: { color: '#fff', fontSize: 24, fontWeight: '700' },
  brand: { color: c.ink, fontSize: 12, fontWeight: '800', letterSpacing: 1.3 },
  brandSub: { color: c.muted, fontSize: 12, marginTop: 2 },
  headerNote: { color: c.muted, fontSize: 12 },
  layout: { flex: 1, flexDirection: 'row' },
  sidebar: {
    width: 230,
    backgroundColor: c.surface,
    borderRightWidth: 1,
    borderColor: c.border,
    padding: 24,
  },
  sidebarLabel: {
    color: c.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 14,
  },
  sidebarCopy: { color: c.muted, fontSize: 13, lineHeight: 20, marginBottom: 12 },
  navActive: { padding: 14, minHeight: 48, borderRadius: 10, backgroundColor: c.pale },
  navText: { color: c.primaryDark, fontWeight: '700', fontSize: 15 },
  scroll: { flex: 1 },
  main: {
    paddingVertical: 35,
    paddingHorizontal: 48,
    width: '100%',
    maxWidth: 1240,
    alignSelf: 'center',
  },
  mainCompact: { paddingHorizontal: 20, paddingVertical: 24 },
  breadcrumb: { marginBottom: 32 },
  breadcrumbText: { color: c.muted, fontWeight: '700', fontSize: 10, letterSpacing: 1.4 },
  eyebrow: {
    color: c.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.7,
    marginBottom: 12,
  },
  headline: {
    color: c.ink,
    fontSize: 48,
    lineHeight: 55,
    letterSpacing: -1.5,
    fontWeight: '700',
    maxWidth: 700,
  },
  detailTitle: { color: c.ink, fontSize: 38, lineHeight: 46, fontWeight: '700', letterSpacing: -1 },
  intro: {
    color: c.muted,
    fontSize: 16,
    lineHeight: 25,
    maxWidth: 620,
    marginTop: 14,
    marginBottom: 28,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.surface,
    borderRadius: 12,
    borderColor: c.control,
    borderWidth: 1,
    minHeight: 60,
    maxWidth: 720,
    paddingHorizontal: 18,
    marginBottom: 42,
  },
  searchIcon: { fontSize: 28, color: c.primary, marginRight: 12 },
  searchInput: { flex: 1, color: c.ink, fontSize: 16, minHeight: 48 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 10,
    marginBottom: 8,
  },
  sectionKicker: {
    color: c.primary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 7,
  },
  sectionTitle: { color: c.ink, fontSize: 23, fontWeight: '700', lineHeight: 30 },
  count: { color: c.muted, fontSize: 13 },
  catalogueControls: { gap: 8, marginTop: 16, maxWidth: 720 },
  cataloguePicker: {
    minHeight: 48,
    width: '100%',
    maxWidth: 320,
    color: c.ink,
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 8,
  },
  cataloguePager: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  bodyMuted: { color: c.muted, fontSize: 14, lineHeight: 22 },
  card: {
    marginTop: 20,
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
    maxWidth: 720,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  pill: {
    backgroundColor: c.pale,
    color: c.primary,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 20,
    overflow: 'hidden',
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: '800',
  },
  cardArrow: { color: c.primary, fontSize: 22 },
  cardTitle: { color: c.ink, fontSize: 23, fontWeight: '700' },
  cardDescription: { color: c.muted, marginTop: 6, fontSize: 14 },
  cardDivider: { height: 1, backgroundColor: c.border, marginVertical: 22 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 40 },
  factLabel: {
    color: c.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 8,
  },
  factValue: { color: c.ink, fontSize: 24, fontWeight: '700' },
  factValueSmall: { color: c.ink, fontSize: 17, fontWeight: '700' },
  factUnit: { color: c.muted, fontSize: 12, fontWeight: '400' },
  factSmall: { color: c.muted, fontSize: 13, marginTop: 5 },
  sourceLine: { color: c.muted, fontSize: 12, marginTop: 18 },
  cardAction: { color: c.primary, fontWeight: '700', marginTop: 12 },
  reviewedBadge: { color: c.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  liveBadge: { color: c.amber, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  featured: {
    marginTop: 16,
    padding: 16,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 12,
    gap: 4,
  },
  featuredTitle: { color: c.ink, fontSize: 18, fontWeight: '700' },
  explore: {
    marginTop: 16,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 10,
    borderColor: c.primary,
    borderWidth: 1,
  },
  exploreText: { color: c.primary, fontWeight: '700', fontSize: 14 },
  empty: {
    backgroundColor: c.surface,
    padding: 24,
    borderRadius: 16,
    gap: 12,
    marginTop: 20,
    maxWidth: 720,
  },
  infoBand: {
    backgroundColor: c.pale,
    borderRadius: 12,
    padding: 22,
    marginTop: 28,
    maxWidth: 900,
  },
  infoTitle: { color: c.primaryDark, fontSize: 16, fontWeight: '700', marginBottom: 7 },
  infoCopy: { color: c.primaryDark, fontSize: 14, lineHeight: 22, marginTop: 5 },
  back: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', marginBottom: 18 },
  backText: { color: c.primary, fontWeight: '700' },
  detailFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 28, marginBottom: 32 },
  detailFact: { minWidth: 175 },
  bigNumber: { color: c.ink, fontSize: 32, fontWeight: '700' },
  metaValue: { color: c.ink, fontWeight: '700', fontSize: 17 },
  chartCard: {
    backgroundColor: c.surface,
    borderRadius: 16,
    borderColor: c.border,
    borderWidth: 1,
    padding: 24,
    maxWidth: 900,
  },
  chartHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  chartBadge: {
    color: c.primary,
    backgroundColor: c.pale,
    padding: 8,
    borderRadius: 8,
    fontWeight: '700',
    fontSize: 11,
    alignSelf: 'flex-start',
    overflow: 'hidden',
  },
  rangeHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: 26,
  },
  rangeTitle: { color: c.ink, fontWeight: '700', fontSize: 14 },
  rangeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'flex-end',
    marginTop: 12,
    marginBottom: 18,
    zIndex: 1,
  },
  rangeField: { minWidth: 120, flexGrow: 1 },
  label: { color: c.muted, fontWeight: '700', fontSize: 12, marginBottom: 6 },
  input: {
    borderColor: c.control,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    color: c.ink,
    height: 48,
    fontSize: 15,
  },
  rangeHelp: { color: c.muted, fontSize: 13, lineHeight: 20, marginTop: 10 },
  rangeError: { color: '#9d2424', fontSize: 14, lineHeight: 21, fontWeight: '700' },
  button: {
    minHeight: 48,
    backgroundColor: c.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  buttonSecondary: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.control },
  buttonDisabled: { backgroundColor: c.pale, borderWidth: 1, borderColor: c.border },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  buttonSecondaryText: { color: c.primaryDark },
  buttonDisabledText: { color: c.muted },
  chartCaption: { color: c.muted, fontSize: 12, lineHeight: 19, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 20 },
  table: { marginTop: 28 },
  tableTitle: { color: c.ink, fontWeight: '700', fontSize: 18, marginBottom: 6 },
  tableRow: {
    borderBottomColor: c.border,
    borderBottomWidth: 1,
    paddingVertical: 12,
    flexDirection: 'row',
    gap: 10,
  },
  tablePeriod: { color: c.ink, width: 82, fontWeight: '600' },
  tableValue: { color: c.ink, width: 90 },
  tableFlag: { color: c.muted, flex: 1 },
  metadata: { maxWidth: 900, marginTop: 36, gap: 8 },
  metadataLine: { color: c.muted, fontSize: 13, lineHeight: 20 },
  link: {
    color: c.primary,
    textDecorationLine: 'underline',
    fontSize: 14,
    lineHeight: 24,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  footer: {
    borderTopColor: c.border,
    borderTopWidth: 1,
    marginTop: 50,
    paddingTop: 20,
    paddingBottom: 30,
  },
  footerText: { color: c.muted, fontSize: 12, lineHeight: 19 },
  versionLink: { color: c.primary, textDecorationLine: 'underline' },
  notice: { backgroundColor: c.warning, borderRadius: 8, padding: 14, marginBottom: 20 },
  noticeText: { color: c.amber, fontSize: 14, lineHeight: 21 },
});
