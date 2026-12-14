/** How long the blob URL stays valid after the click, so the browser can start the download. */
export const revokeDelayMs = 60_000;

type DownloadEnvironment = {
  document: { createElement(tag: 'a'): Pick<HTMLAnchorElement, 'href' | 'download' | 'click'> };
  url: { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void };
  setTimeout: (callback: () => void, delay: number) => unknown;
};

/**
 * Save CSV text as a file. Revoking the object URL in the same task as the click can cancel the
 * download in some browsers, so it is released after a delay instead.
 */
export function downloadCsv(
  csv: string,
  filename: string,
  environment: DownloadEnvironment = {
    document,
    url: URL,
    // Wrapped so the browser's timer is called with the correct `this`.
    setTimeout: (callback, delay) => setTimeout(callback, delay),
  },
) {
  const url = environment.url.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = environment.document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  environment.setTimeout(() => environment.url.revokeObjectURL(url), revokeDelayMs);
}
