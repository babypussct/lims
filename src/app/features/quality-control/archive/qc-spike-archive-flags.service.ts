import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { isFeatureEnabledForUser } from '../../../core/services/feature-rollout';
import { resolveQcSpikeArchiveFlags } from './qc-spike-capture';

/**
 * Fail-closed runtime rollout switches for the QC Spike Spark Archive.
 *
 * Every flag defaults to false so production runtime behavior, Firestore
 * reads/writes, Report publication, and shared baselines remain unchanged until
 * SG0–SG4 gates are explicitly signed off and config/system switches are enabled.
 */
@Injectable({ providedIn: 'root' })
export class QcSpikeArchiveFlagsService {
  private readonly auth = inject(AuthService);
  private readonly captureConfigured = signal<boolean>(false);
  private readonly readConfigured = signal<boolean>(false);
  private readonly canaryUids = signal<string[]>([]);

  readonly captureEnabled = computed(() => isFeatureEnabledForUser(
    this.captureConfigured(),
    this.canaryUids(),
    this.auth.currentUserUid(),
  ));

  readonly readEnabled = computed(() => isFeatureEnabledForUser(
    this.readConfigured(),
    this.canaryUids(),
    this.auth.currentUserUid(),
  ));

  applySystemConfig(config: Record<string, unknown> | null | undefined): void {
    const flags = resolveQcSpikeArchiveFlags(config);
    this.captureConfigured.set(flags.capture);
    this.readConfigured.set(flags.read);
    this.canaryUids.set(flags.canaryUids);
  }
}
