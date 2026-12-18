export type TourStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const maxStoredReleases = 20;

export function tourStorageKey(environment: string): string {
  const safeEnvironment = /^[a-z0-9-]{1,30}$/.test(environment) ? environment : 'development';
  return `abs-explorer:guided-tour:v1:${safeEnvironment}`;
}

export function defaultTourStorage(): TourStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSeenTourReleases(
  environment: string,
  storage: TourStorage | null = defaultTourStorage(),
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(tourStorageKey(environment));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray((parsed as { seenReleaseIds?: unknown }).seenReleaseIds)
    ) {
      return [];
    }
    return (parsed as { seenReleaseIds: unknown[] }).seenReleaseIds
      .filter((item): item is string => typeof item === 'string' && item.length > 0)
      .slice(-maxStoredReleases);
  } catch {
    return [];
  }
}

export function hasSeenTourRelease(
  releaseId: string | null,
  environment: string,
  storage: TourStorage | null = defaultTourStorage(),
): boolean {
  if (!releaseId) return true;
  return readSeenTourReleases(environment, storage).includes(releaseId);
}

export function markTourReleaseSeen(
  releaseId: string | null,
  environment: string,
  storage: TourStorage | null = defaultTourStorage(),
): string[] {
  const current = readSeenTourReleases(environment, storage);
  if (!releaseId) return current;
  const next = [...current.filter((id) => id !== releaseId), releaseId].slice(-maxStoredReleases);
  if (storage) {
    try {
      storage.setItem(tourStorageKey(environment), JSON.stringify({ seenReleaseIds: next }));
    } catch {
      // Ignore storage write errors (e.g. private browsing or quota restrictions).
    }
  }
  return next;
}

export function shouldShowTourPrompt(
  releaseId: string | null,
  environment: string,
  storage: TourStorage | null = defaultTourStorage(),
): boolean {
  if (!releaseId) return false;
  return !hasSeenTourRelease(releaseId, environment, storage);
}
