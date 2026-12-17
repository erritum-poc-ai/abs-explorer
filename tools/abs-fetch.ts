const ABS_HOST = 'data.api.abs.gov.au';
export const MAX_RESPONSE_BYTES = 10_000_000;

export function fetchAbsCsv(url: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  return fetchAbs(url, 'application/vnd.sdmx.data+csv;version=1.0.0;labels=both', fetchImpl);
}

export function fetchAbsMetadata(url: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  return fetchAbs(url, 'application/vnd.sdmx.structure+json', fetchImpl);
}

/** Fetch with a caller-chosen SDMX media type, under the same host and size rules. */
export function fetchAbsAs(
  url: string,
  accept: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Buffer> {
  return fetchAbs(url, accept, fetchImpl);
}

/** Fetch only the official HTTPS endpoint; never follow redirects. */
async function fetchAbs(url: string, accept: string, fetchImpl: typeof fetch): Promise<Buffer> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== ABS_HOST ||
    parsed.port ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('Invalid ABS source URL');
  }
  const response = await fetchImpl(url, {
    headers: {
      Accept: accept,
      'User-Agent': 'ABS-Statistics-Explorer/0.1',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (response.redirected || (response.status >= 300 && response.status < 400))
    throw new Error('ABS redirects are not allowed');
  if (!response.ok) throw new Error(`ABS returned HTTP ${response.status}`);
  if (!response.body) throw new Error('ABS returned an empty response');

  // Count the bytes delivered after fetch decompression rather than trusting a
  // potentially absent or misleading Content-Length header.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('Source response exceeds the 10 MB safety limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}
