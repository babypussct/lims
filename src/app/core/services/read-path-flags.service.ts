import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { GoogleDriveService } from './google-drive.service';
import { isFeatureEnabledForUser, normalizeFeatureCanaryUids } from './feature-rollout';

/**
 * One independent switch per new read path (config/system field -> path).
 * A path that is missing, malformed or not strictly `true` keeps the previous
 * reader, so any single path can be turned off without touching the others.
 */
export const READ_PATH_FLAGS = {
  standardsExport: 'readPathStandardsExport',
  driveCache: 'readPathDriveCache',
  reportVersion: 'readPathReportVersion',
} as const;

export type ReadPath = keyof typeof READ_PATH_FLAGS;

export function resolveReadPathFlags(config: Record<string, unknown> | null | undefined) {
  const enabled = {} as Record<ReadPath, boolean>;
  for (const path of Object.keys(READ_PATH_FLAGS) as ReadPath[]) {
    enabled[path] = config?.[READ_PATH_FLAGS[path]] === true;
  }
  return { enabled, canaryUids: normalizeFeatureCanaryUids(config?.['readPathCanaryUids']) };
}

@Injectable({ providedIn: 'root' })
export class ReadPathFlagsService {
  private readonly auth = inject(AuthService);
  private readonly configured = signal(resolveReadPathFlags(null));

  constructor() {
    // Drive cannot inject this service: AuthService already depends on Drive.
    inject(GoogleDriveService, { optional: true })?.bindSharedReads(() => this.isEnabled('driveCache'));
  }

  applySystemConfig(config: Record<string, unknown> | null | undefined): void {
    this.configured.set(resolveReadPathFlags(config));
  }

  isEnabled(path: ReadPath): boolean {
    const { enabled, canaryUids } = this.configured();
    return isFeatureEnabledForUser(enabled[path], canaryUids, this.auth.currentUserUid());
  }
}
