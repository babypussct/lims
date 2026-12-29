export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_SCHEMA_VERSION = 3;
export const BACKUP_SERIALIZER_VERSION = 1;
export const DEFAULT_BACKUP_APP_ID = 'lims-cloud-fixed';

/**
 * Every top-level collection used by the LIMS namespace. Keep this list
 * intentionally explicit: the runtime discovery pass compares Firestore's
 * actual collection IDs with this catalog and fails closed on drift.
 */
export const V1_COLLECTIONS = [
  'auth_sessions',
  'config',
  'daily_checklists',
  'duty_schedules',
  'duty_staff',
  'inventory',
  'logs',
  'master_analytes',
  'master_devices',
  'master_targets',
  'matrix_types',
  'monthly_stats',
  'notifications',
  'print_jobs',
  'purchase_requests',
  'recipes',
  'reference_standards',
  'requests',
  'results_details',
  'roles_config',
  'sample_description_master',
  'sops',
  'standard_cleanup_batches',
  'standard_code_registry',
  'standard_code_sync_batches',
  'standard_requests',
  'standard_tags',
  'standard_usages',
  'stats',
  'system',
  'system_updates',
  'target_groups',
  'user_preferences',
  'users',
] as const;

// V1 and V2 are immutable: manifests already on Drive are checked against them.
// Live queues are classified here but never replayed by restore.
export const V2_COLLECTIONS = [
  ...V1_COLLECTIONS,
  'duty_ai_profiles', 'duty_swap_requests', 'public_traceability', 'maintenance_runs',
  'qc_spike_baselines', 'qc_spike_blocks', 'qc_spike_ledger',
  'qc_spike_outbox', 'qc_spike_outbox_heads', 'qc_spike_sync', 'qc_spike_sync_runs',
  'standard_code_events', 'standard_code_recall_runs', 'stats_reconciliation',
] as const;

export const FIRESTORE_COLLECTION_CATALOG = [
  ...V2_COLLECTIONS,
  'standard_stocktakes',
] as const;

/**
 * Historical collections that are no longer part of the active application
 * schema but are intentionally retained for audit/disaster-recovery coverage.
 * Keep these separate from FIRESTORE_COLLECTION_CATALOG so manifests remain
 * compatible with the audited active-schema contract used by restore.
 */
export const FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG = [
  'daily_checks',
  'public',
  'stats_aggregates',
] as const;

/** Every app-scoped top-level collection that backup must walk. */
export const FIRESTORE_BACKUP_COLLECTION_CATALOG = [
  ...FIRESTORE_COLLECTION_CATALOG,
  ...FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG,
] as const;

export const FIRESTORE_ROOT_COLLECTION_CATALOG = ['releases'] as const;

export const V1_NESTED = [
  { parentCollection: 'inventory', collection: 'history' },
  { parentCollection: 'reference_standards', collection: 'logs' },
  { parentCollection: 'sops', collection: 'history' },
  { parentCollection: 'requests', collection: 'history' },
] as const;

export const FIRESTORE_SUBCOLLECTION_CATALOG = [
  ...V1_NESTED,
  { parentCollection: 'duty_ai_profiles', collection: 'reviews' },
  { parentCollection: 'duty_swap_requests', collection: 'audit' },
  { parentCollection: 'standard_code_recall_runs', collection: 'items' },
  { parentCollection: 'requests', collection: 'publication_jobs' },
] as const;

export function backupSchema(version: number) {
  if (version === 1) return { collections: V1_COLLECTIONS, nested: V1_NESTED };
  if (version === 2) return { collections: V2_COLLECTIONS, nested: FIRESTORE_SUBCOLLECTION_CATALOG };
  if (version === 3) return { collections: FIRESTORE_COLLECTION_CATALOG, nested: FIRESTORE_SUBCOLLECTION_CATALOG };
  throw new Error(`Manifest schemaVersion ${version} không được hỗ trợ.`);
}

/** Runtime-only collections that must never enter a user-data backup. */
export const FIRESTORE_BACKUP_IGNORED_COLLECTIONS = new Set(['backup_locks', 'security_rate_limits', 'read_snapshots']);

// Retain evidence, but never reactivate worker state or maintenance markers.
export const ARCHIVE_ONLY_COLLECTIONS = new Set([
  'maintenance_runs', 'qc_spike_blocks', 'qc_spike_ledger', 'qc_spike_sync_runs',
]);

export const NEVER_RESTORE_COLLECTIONS = new Set([
  ...ARCHIVE_ONLY_COLLECTIONS,
  'auth_sessions', 'stats_reconciliation', 'publication_jobs',
  'qc_spike_outbox', 'qc_spike_outbox_heads', 'qc_spike_sync',
]);

export const NEVER_RESTORE_FIELD_NAMES = new Set([
  'fcmTokens',
  'accessToken',
  'refreshToken',
  'idToken',
  'sessionCookie',
  'oauthCookie',
]);

export type RestoreMode = 'DRY_RUN' | 'RECOVER_MISSING' | 'RESTORE_SELECTED' | 'FULL_REPLACE';

export type BackupStatus = 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_WARNINGS' | 'FAILED';

export interface BackupPathCount {
  path: string;
  collection: string;
  documentCount: number;
  excludedCount?: number;
  bytes: number;
}

export interface BackupPartManifest {
  name: string;
  driveFileId: string;
  category: 'firestore' | 'auth' | 'drive' | 'deployment' | 'manifest';
  recordCount: number;
  plaintextBytes: number;
  ciphertextBytes: number;
  plaintextSha256: string;
  ciphertextSha256: string;
}

export interface DriveAssetManifest {
  sourceFileId: string;
  sourceName: string;
  sourceMimeType: string;
  sourceParentIds: string[];
  sourceModifiedTime?: string;
  sourceSize?: string;
  exportMimeType: string;
  exportExtension: string;
  encryptedPayloadFileId: string;
  encryptedPayloadFileName: string;
  payloadPlaintextBytes: number;
  payloadPlaintextSha256: string;
  payloadCiphertextSha256: string;
  nativeCopyFileId?: string;
  referencedBy: string[];
  isTemplate: boolean;
  status: 'BACKED_UP' | 'INACCESSIBLE' | 'UNSUPPORTED';
  error?: string;
}

export interface BackupManifest {
  backupId: string;
  formatVersion: number;
  schemaVersion: number;
  serializerVersion: number;
  status: BackupStatus;
  projectId: string;
  appId: string;
  releaseVersion?: string;
  actorUid?: string;
  actorEmail?: string;
  startedAt: string;
  completedAt?: string;
  /** Custom Spark-compatible backup is a logical read, not a Firestore transaction snapshot. */
  snapshot?: {
    consistency: 'LOGICAL_CONSISTENT_READ';
    startedAt: string;
    completedAt?: string;
  };
  driveBackupFolderId: string;
  firestore: {
    topLevelCollections: string[];
    rootCollections: string[];
    nestedPatterns: string[];
    pathCounts: BackupPathCount[];
    totalDocuments: number;
    excludedCollections: Array<{ collection: string; reason: string; documentCount: number }>;
    unknownCollections: string[];
    orphanSubcollectionCount: number;
    scrubbedFieldCount: number;
  };
  auth: {
    userCount: number;
    passwordHashesIncluded: boolean;
    firestoreProfileCount?: number;
    authWithoutProfileCount?: number;
    profileWithoutAuthCount?: number;
  };
  drive: {
    assetCount: number;
    templateCount: number;
    folderCount: number;
    inaccessibleCount: number;
    unsupportedCount: number;
    folders: Array<{
      sourceFolderId: string;
      name: string;
      parentIds: string[];
      status: 'BACKED_UP' | 'INACCESSIBLE';
      error?: string;
    }>;
    assets: DriveAssetManifest[];
  };
  parts: BackupPartManifest[];
  warnings: string[];
  errors: string[];
  quotaUsage: {
    firestoreReads: number;
    firestoreWrites: number;
    driveApiRequests: number;
    driveBytesUploaded: number;
    driveStorageBefore?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
    driveStorageAfter?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  };
  restorePolicies: {
    defaultMode: RestoreMode;
    neverRestoreCollections: string[];
    neverRestoreFields: string[];
  };
  encryption: {
    algorithm: 'aes-256-gcm';
    keyId: string;
    perPartIv: true;
  };
  verification?: {
    status: 'PASSED' | 'FAILED';
    checkedAt: string;
    checkedParts: number;
    checkedAssets: number;
    checkedBytes: number;
    errors?: string[];
  };
}

export interface BackupActor {
  uid: string;
  email?: string;
  appId: string;
}

export interface RestoreCheckpoint {
  restoreId: string;
  backupId: string;
  backupFolderId: string;
  mode: RestoreMode;
  phase: 'STARTED' | 'DRIVE' | 'FIRESTORE' | 'AUTH' | 'COMPLETED' | 'FAILED';
  firestoreBatchesCommitted: number;
  firestoreWritesCommitted: number;
  driveFoldersProcessed: number;
  driveAssetsProcessed: number;
  authBatchesProcessed: number;
  lastPath?: string;
  error?: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
}

export function configuredBackupAppId(): string {
  const appId = process.env['LIMS_APP_ID'] || process.env['APP_ID'] || DEFAULT_BACKUP_APP_ID;
  if (!/^[A-Za-z0-9_-]+$/.test(appId)) {
    throw new Error('LIMS_APP_ID/APP_ID contains unsupported characters.');
  }
  return appId;
}

export function appPath(appId: string): string {
  return `artifacts/${appId}`;
}

export function pathBelongsToApp(path: string, appId: string): boolean {
  return path === appPath(appId) || path.startsWith(`${appPath(appId)}/`);
}

export function safeBackupName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 140) || 'unnamed';
}
