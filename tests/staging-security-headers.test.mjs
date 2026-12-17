import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  configuredAssetHeaders,
  rolloutHeaders,
  rolloutPreviousValues,
  unexpectedHeaders,
} from '../tools/staging-security-headers.mjs';

it('disallows inline scripts and styles, embedding, referrer disclosure and browser permissions', () => {
  const headers = configuredAssetHeaders();
  const directives = Object.fromEntries(
    headers['content-security-policy'].split(';').map((directive) => {
      const [name, ...sources] = directive.trim().split(' ');
      return [name, sources];
    }),
  );
  expect(directives['default-src']).toEqual(["'none'"]);
  expect(directives['script-src']).toEqual(["'self'"]);
  expect(directives['style-src']).toEqual(["'self'"]);
  expect(directives['style-src-elem']).toBeUndefined();
  expect(directives['style-src-attr']).toBeUndefined();
  expect(directives['frame-ancestors']).toEqual(["'none'"]);
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['permissions-policy']).toBe('camera=(), geolocation=(), microphone=()');
});

it('isolates the browsing context and resources from other origins (OWASP Secure Headers)', () => {
  const headers = configuredAssetHeaders();
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['cross-origin-resource-policy']).toBe('same-origin');
  // One year, without includeSubDomains/preload: the shared workers.dev parent is not ours.
  expect(headers['strict-transport-security']).toBe('max-age=31536000');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  const directives = headers['content-security-policy'].split(';').map((d) => d.trim());
  for (const directive of ["object-src 'none'", "base-uri 'none'", "form-action 'none'"]) {
    expect(directives).toContain(directive);
  }
  // Deprecated or harmful headers stay out of the policy.
  expect(headers).not.toHaveProperty('x-xss-protection');
  expect(headers).not.toHaveProperty('expect-ct');
  expect(headers).not.toHaveProperty('public-key-pins');
});

it('allows rollout headers to be absent until deployed, but never weakened', () => {
  const expected = configuredAssetHeaders();
  for (const name of rolloutHeaders) expect(expected).toHaveProperty(name);
  const notYetDeployed = { ...expected };
  for (const name of rolloutHeaders) delete notYetDeployed[name];
  expect(unexpectedHeaders(notYetDeployed)).toEqual([]);
  expect(unexpectedHeaders({ ...expected, 'cross-origin-opener-policy': 'unsafe-none' })).toEqual([
    'cross-origin-opener-policy',
  ]);
  // Established headers never get the rollout allowance.
  const withoutCsp = { ...expected };
  delete withoutCsp['content-security-policy'];
  expect(unexpectedHeaders(withoutCsp)).toEqual(['content-security-policy']);
});

it('allows connections only to the app itself and the ABS Data API', () => {
  const csp = configuredAssetHeaders()['content-security-policy'];
  const connect = csp
    .split(';')
    .map((directive) => directive.trim().split(' '))
    .find(([name]) => name === 'connect-src');
  expect(connect).toEqual(['connect-src', "'self'", 'https://data.api.abs.gov.au']);
});

it('accepts only the exact previously deployed CSP values during rollout', () => {
  const expected = configuredAssetHeaders();
  const previous = expected['content-security-policy'].replace(
    "style-src 'self';",
    "style-src 'self' 'unsafe-inline';",
  );
  expect(rolloutPreviousValues.get('content-security-policy')).toEqual(
    new Set([previous, previous.replace(' https://data.api.abs.gov.au', '')]),
  );
  expect(unexpectedHeaders({ ...expected, 'content-security-policy': previous })).toEqual([]);
  expect(
    unexpectedHeaders({
      ...expected,
      'content-security-policy': previous.replace("connect-src 'self'", 'connect-src *'),
    }),
  ).toEqual(['content-security-policy']);
});

it('gives React Native Web a same-origin stylesheet without inline markup', () => {
  const html = readFileSync('apps/explorer/public/index.html', 'utf8');
  expect(html).toContain('<link id="react-native-stylesheet" rel="stylesheet" href="/rnw.css"');
  expect(html).toContain('<link rel="stylesheet" href="/expo-reset.css"');
  expect(html).not.toMatch(/<(script|style)\b|\sstyle=/i);
});

it('detects missing or weakened staging headers without printing response values', () => {
  const expected = configuredAssetHeaders();
  expect(unexpectedHeaders(expected)).toEqual([]);
  const actual = { ...expected };
  delete actual['x-frame-options'];
  expect(unexpectedHeaders({ ...actual, 'referrer-policy': 'unsafe-url' })).toEqual([
    'x-frame-options',
    'referrer-policy',
  ]);
});

it('does not require new security headers before the staging build is deployed and verified', () => {
  const monitor = parse(readFileSync('.github/workflows/staging-monitor.yml', 'utf8'));
  expect(monitor.on.workflow_dispatch.inputs.verify_security_headers.default).toBe(false);
  const step = monitor.jobs.smoke.steps.find(({ run }) => run === 'node tools/staging-smoke.mjs');
  expect(step.env.VERIFY_STAGING_HEADERS).toBe(
    "${{ inputs.verify_security_headers || vars.STAGING_VERIFY_HEADERS == 'true' }}",
  );
});
