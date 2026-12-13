import { pathToFileURL } from 'node:url';
import { unexpectedHeaders } from './staging-security-headers.mjs';

export const productionUrl = 'https://abs-explorer-prod.ckwyil.workers.dev/';
const bundlePattern = /src="(\/_expo\/static\/js\/web\/[a-zA-Z0-9._-]+\.js)"/;

export function extractBundlePath(html) {
  return bundlePattern.exec(html)?.[1] ?? null;
}

export function validatePublicProductionResponse(status, headers) {
  if (status !== 200) {
    return `Production returned HTTP ${status} instead of 200 (public access check failed).`;
  }
  const contentType = headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return `Production returned unexpected content-type: ${contentType || 'missing'}.`;
  }
  const badHeaders = unexpectedHeaders(headers);
  if (badHeaders.length) {
    return `Production response headers did not match policy: ${badHeaders.join(', ')}.`;
  }
  return null;
}

async function fetchPublic(pathname) {
  const response = await fetch(new URL(pathname, productionUrl), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const headers = Object.fromEntries(response.headers.entries());
  const text = await response.text();
  return { status: response.status, headers, text };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = await fetchPublic('/');
  const failure = validatePublicProductionResponse(home.status, home.headers);
  if (failure) throw new Error(failure);

  const expectedCommit = process.env.EXPECTED_COMMIT?.trim() ?? '';
  if (expectedCommit) {
    if (!/^[a-f0-9]{7,40}$/.test(expectedCommit)) {
      throw new Error('EXPECTED_COMMIT must be a 7-40 character lowercase hex commit SHA.');
    }
    const bundlePath = extractBundlePath(home.text);
    if (!bundlePath) throw new Error('Could not locate exported web JavaScript bundle in HTML.');
    const bundle = await fetchPublic(bundlePath);
    if (bundle.status !== 200) {
      throw new Error(`Production bundle returned HTTP ${bundle.status}.`);
    }
    if (!bundle.text.includes(expectedCommit)) {
      throw new Error(`Production bundle did not contain expected commit ${expectedCommit}.`);
    }
  }
  console.log('Production is publicly reachable (HTTP 200) with expected security headers.');
}
