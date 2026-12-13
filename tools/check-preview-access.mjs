import { pathToFileURL } from 'node:url';

const accessOrigin = 'https://frosty-frog-a0aa.cloudflareaccess.com';
const workerPrefix = 'abs-explorer-dev-';

export function previewUrlForWorker(worker) {
  const slug = worker.startsWith(workerPrefix) ? worker.slice(workerPrefix.length) : '';
  if (
    !slug ||
    slug.length > 40 ||
    slug.startsWith('-') ||
    slug.endsWith('-') ||
    !/^[a-z0-9-]+$/.test(slug)
  ) {
    throw new Error('Preview Worker name must match abs-explorer-dev-<slug>.');
  }
  return `https://${worker}.ckwyil.workers.dev/`;
}

export function isPreviewAccessRedirect(status, location) {
  if (![302, 303, 307, 308].includes(status) || !location) return false;
  try {
    const { origin, pathname, username, password } = new URL(location);
    return (
      !username &&
      !password &&
      origin === accessOrigin &&
      pathname.startsWith('/cdn-cgi/access/login/')
    );
  } catch {
    return false;
  }
}

async function checkWithPropagationRetry(url, maxAttempts = 6, delayMs = 3_000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (isPreviewAccessRedirect(response.status, location)) return;
    // Fail immediately on non-404 responses (for example HTTP 200 public exposure).
    if (response.status !== 404 || attempt === maxAttempts) {
      throw new Error(
        `Preview did not redirect signed-out traffic to Access (HTTP ${response.status}).`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const worker = process.argv[2] ?? '';
  const url = previewUrlForWorker(worker);
  await checkWithPropagationRetry(url);
  console.log(`Preview Worker ${worker} redirects signed-out requests to Cloudflare Access.`);
}
