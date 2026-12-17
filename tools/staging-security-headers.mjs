import { readFileSync } from 'node:fs';

export function configuredAssetHeaders() {
  const [rule, ...lines] = readFileSync('apps/explorer/public/_headers', 'utf8')
    .trimEnd()
    .split(/\r?\n/);
  if (rule !== '/*') throw new Error('Expected a single all-assets header policy.');
  return Object.fromEntries(
    lines.map((line) => {
      const index = line.indexOf(':');
      if (index < 1 || !line.startsWith('  ')) throw new Error('Invalid asset header rule.');
      return [line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim()];
    }),
  );
}

/**
 * Headers added to `_headers` after the last production release. Production is deployed
 * manually, so monitors built from `main` would otherwise fail until the next release.
 * A rollout header may be absent, but if it is present it must match exactly. Remove entries
 * once staging and production both serve them (see docs/security.md, "Secure headers").
 */
export const rolloutHeaders = new Set([
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'strict-transport-security',
]);

/**
 * Exact previous values still accepted while a changed header rolls out (#198 lets the app
 * connect to the ABS Data API). Remove once staging and production both serve the new value.
 */
export const rolloutPreviousValues = new Map([
  [
    'content-security-policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'",
  ],
]);

export function unexpectedHeaders(actual) {
  return Object.entries(configuredAssetHeaders())
    .filter(([name, expected]) => {
      const value = actual[name]?.trim();
      if (value === undefined && rolloutHeaders.has(name)) return false;
      if (value !== undefined && value === rolloutPreviousValues.get(name)) return false;
      return value !== expected;
    })
    .map(([name]) => name);
}
