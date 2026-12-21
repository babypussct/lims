import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import {
  MAX_SAVED_EXPORT_PRESETS,
  STANDARD_EXPORT_PREFS_PREFIX,
  StoredStandardExportPrefs,
  normalizeExportConfig,
  parseStoredExportPrefs,
} from './standard-export.config';
import { SavedUserExportPreset, StandardExportConfig } from './standard-export.types';

@Injectable({ providedIn: 'root' })
export class StandardExportPresetsService {
  private readonly auth = inject(AuthService);

  private readonly rawPresets = signal<SavedUserExportPreset[]>([]);
  private readonly rawLastConfig = signal<StandardExportConfig | null>(null);
  private activeUid: string | null = null;

  readonly savedPresets = computed(() => this.rawPresets());
  readonly lastExportConfig = computed(() => this.rawLastConfig());

  constructor() {
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      if (uid === this.activeUid) return;
      this.activeUid = uid;
      if (!uid) {
        this.rawPresets.set([]);
        this.rawLastConfig.set(null);
        return;
      }
      this.loadForUid(uid);
    });
  }

  savePreset(name: string, config: StandardExportConfig): SavedUserExportPreset | null {
    const cleanName = name.trim();
    if (!cleanName) return null;
    const normalized = normalizeExportConfig(config, { hasSelection: true });
    const existing = this.rawPresets().find(
      item => item.name.toLowerCase() === cleanName.toLowerCase()
    );
    const entry: SavedUserExportPreset = {
      id: existing?.id || `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      updatedAt: Date.now(),
      config: normalized,
    };

    const next = [entry, ...this.rawPresets().filter(item => item.id !== entry.id)]
      .slice(0, MAX_SAVED_EXPORT_PRESETS);
    this.rawPresets.set(next);
    this.persist();
    return entry;
  }

  deletePreset(id: string): void {
    this.rawPresets.update(list => list.filter(item => item.id !== id));
    this.persist();
  }

  recordLastConfig(config: StandardExportConfig): void {
    this.rawLastConfig.set(normalizeExportConfig(config, { hasSelection: true }));
    this.persist();
  }

  private getStorageKey(uid: string): string {
    return `${STANDARD_EXPORT_PREFS_PREFIX}${uid}`;
  }

  private loadForUid(uid: string): void {
    try {
      const parsed = parseStoredExportPrefs(localStorage.getItem(this.getStorageKey(uid)));
      this.rawPresets.set(parsed.presets);
      this.rawLastConfig.set(parsed.lastConfig);
    } catch {
      this.rawPresets.set([]);
      this.rawLastConfig.set(null);
    }
  }

  private persist(): void {
    if (!this.activeUid) return;
    try {
      const payload: StoredStandardExportPrefs = {
        lastConfig: this.rawLastConfig(),
        presets: this.rawPresets(),
      };
      localStorage.setItem(this.getStorageKey(this.activeUid), JSON.stringify(payload));
    } catch {
      // LocalStorage can be unavailable in restricted/private environments.
    }
  }
}
