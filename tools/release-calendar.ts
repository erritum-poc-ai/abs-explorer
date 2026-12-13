import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';

export const CALENDAR_URL = 'https://www.abs.gov.au/release-calendar/latest-releases';
export const MAX_CALENDAR_BYTES = 2_000_000;
export const MAX_CALENDAR_PAGES = 50;
export type ReleaseEntry = { url: string; title: string; date: string; topic: string };
type Node = Tree.Node;
type Element = Tree.Element;

function elements(root: Node, predicate: (element: Element) => boolean): Element[] {
  const result: Element[] = [];
  const stack: Node[] = [root];
  while (stack.length) {
    const current = stack.pop()!;
    if ('tagName' in current && predicate(current)) result.push(current);
    if ('childNodes' in current) stack.push(...current.childNodes.slice().reverse());
  }
  return result;
}
const attr = (node: Element, name: string) => node.attrs.find((item) => item.name === name)?.value;
const hasClass = (node: Element, name: string) =>
  (attr(node, 'class') ?? '').split(/\s+/).includes(name);
function text(root: Node): string {
  if (root.nodeName === '#text') return (root as Tree.TextNode).value;
  return 'childNodes' in root ? root.childNodes.map(text).join(' ') : '';
}

export function safeReleaseUrl(href: string): string | null {
  if (
    href.length > 512 ||
    href !== href.trim() ||
    [...href].some(
      (character) => character.charCodeAt(0) <= 32 || character === '\\' || character === '%',
    )
  )
    return null;
  try {
    const url = new URL(href, 'https://www.abs.gov.au');
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'www.abs.gov.au' ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    if (!/^\/(?:statistics|articles|media-centre)\/[a-z0-9/-]+$/i.test(url.pathname)) return null;
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function parseCalendarPage(html: string): {
  entries: ReleaseEntry[];
  invalid: number;
  next: boolean;
} {
  const document = parse(html);
  const views = elements(
    document,
    (element) =>
      hasClass(element, 'view-release-calendar') &&
      hasClass(element, 'view-display-id-release_calendar_latest_releases'),
  );
  if (views.length !== 1) throw new Error('Unexpected ABS release calendar layout');
  const containers = elements(views[0], (element) => hasClass(element, 'view-content'));
  if (containers.length !== 1) throw new Error('ABS release calendar entries unavailable');
  const rows = elements(containers[0], (element) => hasClass(element, 'views-row'));
  if (!rows.length || rows.length > 100)
    throw new Error('Unexpected ABS release calendar row count');
  let invalid = 0;
  const entries: ReleaseEntry[] = [];
  for (const row of rows) {
    const links = elements(row, (element) => element.tagName === 'h3').flatMap((heading) =>
      elements(heading, (element) => element.tagName === 'a'),
    );
    const times = elements(row, (element) => element.tagName === 'time');
    const href = links.length === 1 ? attr(links[0], 'href') : undefined;
    const url = href ? safeReleaseUrl(href) : null;
    const title = links.length === 1 ? text(links[0]).replace(/\s+/g, ' ').trim() : '';
    const date = times.length === 1 ? (attr(times[0], 'datetime') ?? '') : '';
    const topic = elements(row, (element) =>
      hasClass(element, 'views-field-field-abs-topic-releases'),
    )
      .map(text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      !url ||
      !title ||
      title.length > 250 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      topic.length > 250
    ) {
      invalid++;
      continue;
    }
    entries.push({ url, title, date, topic });
  }
  const next = elements(
    views[0],
    (element) =>
      element.tagName === 'a' && (attr(element, 'rel') ?? '').split(/\s+/).includes('next'),
  );
  if (next.length > 1) throw new Error('Ambiguous ABS calendar pagination');
  return { entries, invalid, next: next.length === 1 };
}

export async function fetchCalendarPage(
  page: number,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!Number.isSafeInteger(page) || page < 0 || page >= MAX_CALENDAR_PAGES)
    throw new Error('Invalid calendar page number');
  const url = new URL(CALENDAR_URL);
  if (page) url.searchParams.set('page', String(page));
  const response = await fetcher(url, {
    headers: {
      Accept: 'text/html',
      'User-Agent':
        'ABS-Statistics-Explorer/0.1 (+https://github.com/erritum-poc-ai/test-t3-code-ai)',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok || response.redirected || !response.body)
    throw new Error('ABS release calendar request failed');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_CALENDAR_BYTES) {
        await reader.cancel();
        throw new Error('ABS release calendar exceeds size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

export async function readAllReleases(
  fetcher: typeof fetch = fetch,
  pause: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 1_000)),
): Promise<{ entries: ReleaseEntry[]; invalid: number; pages: number }> {
  const entries: ReleaseEntry[] = [];
  let invalid = 0;
  for (let page = 0; page < MAX_CALENDAR_PAGES; page++) {
    if (page) await pause();
    const result = parseCalendarPage(await fetchCalendarPage(page, fetcher));
    entries.push(...result.entries);
    invalid += result.invalid;
    if (!result.next) return { entries, invalid, pages: page + 1 };
  }
  throw new Error('ABS calendar exceeds page limit; refusing incomplete sync');
}
