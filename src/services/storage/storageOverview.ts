import { StudioProject } from '../../types/studio';

export interface StorageOverview {
  projectCount: number;
  projectBytes: number;
  originUsageBytes: number | null;
  originQuotaBytes: number | null;
}

/**
 * Estimates the serialized size of the user's locally saved projects.
 * This is an estimate of project records, not a byte-perfect IndexedDB measurement.
 */
export async function getStorageOverview(projects: StudioProject[]): Promise<StorageOverview> {
  const projectBytes = projects.reduce((total, project) => {
    try {
      return total + new Blob([JSON.stringify(project)]).size;
    } catch {
      return total;
    }
  }, 0);

  let originUsageBytes: number | null = null;
  let originQuotaBytes: number | null = null;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      originUsageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
      originQuotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
    }
  } catch {
    // Storage estimates are optional and may be unavailable in some browsers.
  }

  return {
    projectCount: projects.length,
    projectBytes,
    originUsageBytes,
    originQuotaBytes,
  };
}

export function formatStorageBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return 'Indisponível';
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${unit}`;
}
