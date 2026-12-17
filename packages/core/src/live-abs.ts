import { periodIndex, type Frequency, type Observation } from './domain';

/** One ABS dataflow the app can browse and load live: [id, version, name]. */
export type DataflowEntry = readonly [id: string, version: string, name: string];
export type LiveCode = { id: string; name: string };
export type LiveDimension = { id: string; name: string; codes: LiveCode[] };
export type LiveStructure = { dimensions: LiveDimension[] };
export type LiveSeries = {
  frequency: Frequency;
  unit: string;
  multiplier: string;
  dimensions: Record<string, string>;
  observations: Observation[];
};

export const liveApi = 'https://data.api.abs.gov.au/rest';
export const structureAccept = 'application/vnd.sdmx.structure+json';
// CORS-safelisted value (no preflight); the ABS API returns SDMX-JSON 1.0 for it.
export const dataAccept = 'application/vnd.sdmx.data+json; version=1.0';
export const maxLiveCodes = 10_000;
export const maxLiveObservations = 5_000;

const flowIdPattern = /^[A-Z0-9_-]{1,80}$/;
const codePattern = /^[A-Za-z0-9_@-]{1,64}$/;
const dimensionPattern = /^[A-Z][A-Z0-9_]{0,79}$/;

export function validFlowId(id: string) {
  return flowIdPattern.test(id);
}

export function validVersion(version: string) {
  const parts = version.split('.');
  return (
    version.length <= 32 &&
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => /^\d{1,6}$/.test(part))
  );
}

export function validCode(code: string) {
  return codePattern.test(code);
}

function cleanText(value: unknown, fallback: string, max = 300): string {
  if (typeof value !== 'string') return fallback;
  // Strip control characters; React renders text safely but keep labels tidy and bounded.
  // eslint-disable-next-line no-control-regex -- Control characters are deliberately removed.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return text ? text.slice(0, max) : fallback;
}

function flowPath([id, version]: DataflowEntry) {
  if (!validFlowId(id) || !validVersion(version)) throw new Error('Invalid dataflow reference');
  return { id, version };
}

/** Dimensions and the codes actually used by the dataflow (content constraint applied). */
export function structureUrl(flow: DataflowEntry) {
  const { id, version } = flowPath(flow);
  return `${liveApi}/dataflow/ABS/${id}/${version}?references=all&detail=referencepartial`;
}

export function seriesKey(structure: LiveStructure, selection: Record<string, string>) {
  return structure.dimensions
    .map(({ id, codes }) => {
      const code = selection[id];
      if (!code || !validCode(code) || !codes.some((item) => item.id === code))
        throw new Error(`Choose a value for ${id}`);
      return code;
    })
    .join('.');
}

export function seriesUrl(flow: DataflowEntry, key: string) {
  const { id, version } = flowPath(flow);
  if (!key.split('.').every(validCode)) throw new Error('Invalid series key');
  return `${liveApi}/data/ABS,${id},${version}/${key}`;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Read the codelist reference from an SDMX structure URN, e.g. ...Codelist=ABS:CL_SEX(1.0.0). */
function urnRef(urn: unknown) {
  if (typeof urn !== 'string' || urn.length > 300) return null;
  // Split by hand rather than with one regex with optional groups (security/detect-unsafe-regex).
  const reference = urn.slice(urn.lastIndexOf('=') + 1);
  const open = reference.indexOf('(');
  const close = reference.indexOf(')', open);
  const [agency, id] = reference.slice(0, open).split(':');
  const version = reference.slice(open + 1, close);
  const rest = reference.slice(close + 1);
  const item = rest.startsWith('.') ? rest.slice(1) : undefined;
  const word = /^[A-Za-z0-9_-]+$/;
  if (
    open < 0 ||
    close < 0 ||
    !word.test(agency ?? '') ||
    !word.test(id ?? '') ||
    !/^[0-9.]+$/.test(version) ||
    (rest && (!item || !word.test(item)))
  )
    return null;
  return { agency, id, version, item };
}

/** Parse an SDMX-JSON 2.0 structure message for one dataflow into pickable dimensions. */
export function parseStructure(input: unknown, flow: DataflowEntry): LiveStructure {
  const data = isObject(input) && isObject(input.data) ? input.data : null;
  if (!data) throw new Error('Not an SDMX structure message');
  const [id, version] = flow;
  const flows = array(data.dataflows).filter(isObject);
  const metadata = flows.find((item) => item.id === id && item.version === version);
  if (!metadata) throw new Error('Structure does not describe the requested dataflow');
  const structureRef = urnRef(metadata.structure);
  const structures = array(data.dataStructures).filter(isObject);
  const structure = structures.find(
    (item) => item.id === structureRef?.id && item.version === structureRef?.version,
  );
  const components = isObject(structure?.dataStructureComponents)
    ? structure.dataStructureComponents
    : null;
  const list = isObject(components?.dimensionList) ? components.dimensionList : null;
  if (!list) throw new Error('Missing dimension list');
  const time = array(list.timeDimensions ?? list.timeDimension).filter(isObject);
  if (time.length !== 1 || time[0].id !== 'TIME_PERIOD')
    throw new Error('Expected a single TIME_PERIOD dimension');
  const raw = array(list.dimensions)
    .filter(isObject)
    .sort((a, b) => Number(a.position) - Number(b.position));
  if (raw.length < 1 || raw.length > 32) throw new Error('Unsupported number of dimensions');
  if (raw.some((dimension, i) => Number(dimension.position) !== i + 1))
    throw new Error('Dimension positions are not contiguous');
  if (Number(time[0].position) !== raw.length + 1)
    throw new Error('TIME_PERIOD is not the last dimension');

  const codelists = array(data.codelists).filter(isObject);
  const concepts = new Map<string, string>();
  for (const scheme of array(data.conceptSchemes).filter(isObject))
    for (const concept of array(scheme.concepts).filter(isObject))
      if (typeof concept.id === 'string')
        concepts.set(
          `${String(scheme.id)}(${String(scheme.version)}).${concept.id}`,
          String(concept.name ?? ''),
        );

  let total = 0;
  const dimensions = raw.map((dimension) => {
    const dimensionId = String(dimension.id);
    if (!dimensionPattern.test(dimensionId) || dimension.type === 'TimeDimension')
      throw new Error('Invalid dimension');
    const representation = isObject(dimension.localRepresentation)
      ? dimension.localRepresentation
      : null;
    const ref = urnRef(representation?.enumeration);
    const codelist = codelists.find((item) => item.id === ref?.id && item.version === ref?.version);
    if (!codelist) throw new Error(`Dimension ${dimensionId} has no codelist`);
    const codes = array(codelist.codes)
      .filter(isObject)
      .flatMap((code) =>
        typeof code.id === 'string' && validCode(code.id)
          ? [{ id: code.id, name: cleanText(code.name, code.id) }]
          : [],
      );
    if (codes.length === 0) throw new Error(`Dimension ${dimensionId} has no usable codes`);
    if (new Set(codes.map((code) => code.id)).size !== codes.length)
      throw new Error(`Dimension ${dimensionId} has duplicate codes`);
    total += codes.length;
    const concept = urnRef(dimension.conceptIdentity);
    const conceptName = concept
      ? concepts.get(`${concept.id}(${concept.version}).${concept.item ?? ''}`)
      : undefined;
    return { id: dimensionId, name: cleanText(conceptName, dimensionId, 120), codes };
  });
  if (total > maxLiveCodes) throw new Error('Too many codes to present');
  return { dimensions };
}

/**
 * Codes that have data given the dimensions chosen so far. Empty positions are wildcards,
 * so choosing dimensions in order only ever offers combinations that exist.
 */
export function availabilityUrl(
  flow: DataflowEntry,
  structure: LiveStructure,
  selection: Record<string, string>,
) {
  const { id, version } = flowPath(flow);
  const key = structure.dimensions
    .map(({ id: dimension }) => {
      const code = selection[dimension] ?? '';
      if (code && !validCode(code)) throw new Error('Invalid code');
      return code;
    })
    .join('.');
  return `${liveApi}/availableconstraint/ABS,${id},${version}/${key.replaceAll('.', '') ? key : 'all'}`;
}

export type LiveAvailability = {
  codes: Record<string, string[]>;
  observationCount: number | null;
  /** First and last time periods with data (ISO date-times), when ABS reports them. */
  timeRange: { start: string; end: string } | null;
};

export function parseAvailability(input: unknown, structure: LiveStructure): LiveAvailability {
  const data = isObject(input) && isObject(input.data) ? input.data : null;
  const constraints = array(data?.dataConstraints).filter(isObject);
  if (constraints.length !== 1) throw new Error('Expected one availability constraint');
  const regions = array(constraints[0].cubeRegions).filter(isObject);
  const codes: Record<string, string[]> = Object.fromEntries(
    structure.dimensions.map(({ id }) => [id, []]),
  );
  let timeRange: LiveAvailability['timeRange'] = null;
  for (const region of regions) {
    if (region.include === false) continue;
    for (const keyValue of array(region.keyValues).filter(isObject)) {
      if (keyValue.id === 'TIME_PERIOD' && isObject(keyValue.timeRange)) {
        const { startPeriod, endPeriod } = keyValue.timeRange;
        const start = isObject(startPeriod) ? startPeriod.period : null;
        const end = isObject(endPeriod) ? endPeriod.period : null;
        if (typeof start === 'string' && typeof end === 'string') timeRange = { start, end };
      }
      const dimension = structure.dimensions.find((item) => item.id === keyValue.id);
      if (!dimension) continue;
      for (const value of array(keyValue.values).filter(isObject))
        if (
          typeof value.value === 'string' &&
          dimension.codes.some((code) => code.id === value.value) &&
          !codes[dimension.id].includes(value.value)
        )
          codes[dimension.id].push(value.value);
    }
  }
  const metric = array(constraints[0].annotations)
    .filter(isObject)
    .find((item) => item.id === 'obs_count');
  const count = Number(metric?.title);
  return { codes, observationCount: Number.isFinite(count) ? count : null, timeRange };
}

export async function loadAvailability(
  flow: DataflowEntry,
  structure: LiveStructure,
  selection: Record<string, string>,
  fetcher: LiveFetch,
) {
  return parseAvailability(
    await getJson(availabilityUrl(flow, structure, selection), structureAccept, fetcher, 5_000_000),
    structure,
  );
}

export function periodFrequency(period: string): Frequency | null {
  if (periodIndex(period, 'monthly') !== null) return 'monthly';
  if (periodIndex(period, 'quarterly') !== null) return 'quarterly';
  if (periodIndex(period, 'annual') !== null) return 'annual';
  return null;
}

function valueName(dimension: Json | undefined, index: unknown) {
  const values = array(dimension?.values).filter(isObject);
  const value = typeof index === 'number' ? values[index] : undefined;
  if (!value || typeof value.id !== 'string') return null;
  return { id: value.id, name: cleanText(value.name, value.id) };
}

/** Parse an SDMX-JSON 1.0 data message holding exactly one monthly, quarterly or annual series. */
export function parseLiveSeries(input: unknown, key: string): LiveSeries {
  const data = isObject(input) && isObject(input.data) ? input.data : null;
  const structure = isObject(data?.structure) ? data.structure : null;
  const dims = isObject(structure?.dimensions) ? structure.dimensions : null;
  const sets = array(data?.dataSets).filter(isObject);
  if (!dims || sets.length !== 1 || !isObject(sets[0].series))
    throw new Error('Not an SDMX series message');
  const seriesDims = array(dims.series).filter(isObject);
  const time = array(dims.observation).filter(isObject);
  if (time.length !== 1 || time[0].id !== 'TIME_PERIOD')
    throw new Error('Expected observations by TIME_PERIOD');
  const entries = Object.entries(sets[0].series);
  if (entries.length !== 1) throw new Error('The selection must match exactly one series');
  const [indexKey, rawSeries] = entries[0];
  if (!isObject(rawSeries) || !isObject(rawSeries.observations))
    throw new Error('Series has no observations');
  const indices = indexKey.split(':').map(Number);
  const keyParts = key.split('.');
  if (indices.length !== seriesDims.length || keyParts.length !== seriesDims.length)
    throw new Error('Series key does not match the structure');
  const dimensions: Record<string, string> = {};
  seriesDims.forEach((dimension, i) => {
    const value = valueName(dimension, indices[i]);
    if (!value || value.id !== keyParts[i])
      throw new Error('Returned series is not the one requested');
    dimensions[String(dimension.id)] = `${value.id}: ${value.name}`;
  });

  const attributes = isObject(structure?.attributes) ? structure.attributes : null;
  const seriesAttributes = array(attributes?.series).filter(isObject);
  const observationAttributes = array(attributes?.observation).filter(isObject);
  const seriesValues = array(rawSeries.attributes);
  const seriesAttribute = (id: string) => {
    const index = seriesAttributes.findIndex((item) => item.id === id);
    const value = index < 0 ? null : valueName(seriesAttributes[index], seriesValues[index]);
    return value ? `${value.id}: ${value.name}` : '';
  };
  const unit = seriesAttribute('UNIT_MEASURE');
  const multiplier = seriesAttribute('UNIT_MULT');

  const rawObservations = Object.entries(rawSeries.observations);
  if (rawObservations.length === 0 || rawObservations.length > maxLiveObservations)
    throw new Error('Unsupported number of observations');
  let frequency: Frequency | null = null;
  const seen = new Set<string>();
  const observations = rawObservations.map(([timeIndex, raw]) => {
    const period = valueName(time[0], Number(timeIndex))?.id ?? '';
    const periodType = periodFrequency(period);
    if (!periodType || (frequency && frequency !== periodType) || seen.has(period))
      throw new Error(
        `Only monthly, quarterly or annual series can be charted (period "${period.slice(0, 20)}")`,
      );
    frequency = periodType;
    seen.add(period);
    const values = array(raw);
    // Some dataflows send values as decimal text ("5.2") and missing values as "".
    const raw0 = values[0];
    const text = typeof raw0 === 'string' ? raw0.trim() : null;
    const value =
      raw0 === null || text === ''
        ? null
        : text !== null && /^[-+0-9.eE]+$/.test(text) && Number.isFinite(Number(text))
          ? Number(text)
          : raw0;
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
      throw new Error(`Invalid value at ${period}`);
    const observationAttribute = (id: string) => {
      const index = observationAttributes.findIndex((item) => item.id === id);
      const found = index < 0 ? null : valueName(observationAttributes[index], values[index + 1]);
      return found ? `${found.id}: ${found.name}` : '';
    };
    return {
      period,
      value: value as number | null,
      valueText: value === null ? '' : (text ?? String(value)),
      status: observationAttribute('OBS_STATUS'),
      comment: observationAttribute('OBS_COMMENT'),
      attributes: { UNIT_MEASURE: unit, UNIT_MULT: multiplier },
    };
  });
  observations.sort((a, b) => a.period.localeCompare(b.period));
  if (!frequency || !observations.some((item) => item.value !== null))
    throw new Error('Series has no numeric observations');
  return { frequency, unit, multiplier, dimensions, observations };
}

export type LiveFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

async function getJson(url: string, accept: string, fetcher: LiveFetch, maxBytes: number) {
  const response = await fetcher(url, { headers: { Accept: accept } });
  if (response.status === 404) throw new Error('ABS has no data for this selection');
  if (!response.ok) throw new Error(`ABS returned HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > maxBytes) throw new Error('ABS response is too large to show here');
  return JSON.parse(text) as unknown;
}

export async function loadStructure(flow: DataflowEntry, fetcher: LiveFetch) {
  return parseStructure(
    await getJson(structureUrl(flow), structureAccept, fetcher, 20_000_000),
    flow,
  );
}

export async function loadSeries(flow: DataflowEntry, key: string, fetcher: LiveFetch) {
  const url = seriesUrl(flow, key);
  return { url, series: parseLiveSeries(await getJson(url, dataAccept, fetcher, 5_000_000), key) };
}
