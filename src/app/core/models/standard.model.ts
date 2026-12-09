import { QueryDocumentSnapshot } from 'firebase/firestore';

export type StandardTagSource = 'SOP' | 'TARGET_GROUP' | 'CUSTOM';
export type StandardTagCatalogOrigin = 'MANUAL' | 'ACCREDITATION_SCOPE';
export type StandardTagTemplateKind = 'TEST_METHOD';

export type StandardDeviceCode =
  | 'GC'
  | 'GCECD'
  | 'GCMS'
  | 'GCMSMS'
  | 'GCHRMS'
  | 'LCMSMS'
  | 'ICPMS'
  | 'HPLC'
  | 'HPLCUVVIS'
  | 'HPLCFLD'
  | 'HPLCDAD'
  | 'HPLCPDA'
  | 'IC'
  | 'UVVIS'
  | 'AASFLAME'
  | 'ELISA';

export interface StandardDeviceOption {
  key: string;
  code: StandardDeviceCode;
  label: string;
  aliases: string[];
  color: string;
  sortOrder: number;
}

export interface StandardTagOption {
  key: string;
  label: string;
  description?: string;
  /** Human-readable Vietnamese test name shown beside the canonical method code. */
  methodName?: string;
  source: StandardTagSource;
  origin?: StandardTagCatalogOrigin;
  templateKind?: StandardTagTemplateKind;
  methodCode?: string;
  methodSeries?: string;
  deviceCodes?: StandardDeviceCode[];
  sourceLabCode?: string;
  sourceDecision?: string;
  sourceValidFrom?: string;
  sourceValidTo?: string;
  supersededByDecision?: string;
  color?: string;
  selectable: boolean;
  archived?: boolean;
}

export interface StandardTagCatalogItem {
  id: string;
  name: string;
  code?: string;
  description?: string;
  /** Human-readable Vietnamese test name from the accreditation source. */
  methodName?: string;
  color?: string;
  origin?: StandardTagCatalogOrigin;
  templateKind?: StandardTagTemplateKind;
  methodCode?: string;
  deviceCodes?: StandardDeviceCode[];
  sourceAgency?: string;
  sourceDecision?: string;
  sourceLabCode?: string;
  sourceDocument?: string;
  sourceSha256?: string;
  sourceValidFrom?: string;
  sourceValidTo?: string;
  sourcePages?: string;
  supersededByDecision?: string;
  supersededAt?: string;
  seedVersion?: string;
  sortOrder?: number;
  locked?: boolean;
  createdAt?: any;
  createdBy?: string;
  lastUpdated?: any;
  _isDeleted?: boolean;
}

export type StandardTagMergeStatus = 'NOT_REQUESTED' | 'MERGED' | 'SKIPPED_LIMIT';

export interface ReturnStandardResult {
  tagMergeStatus: StandardTagMergeStatus;
  tagMergeWarning?: string;
}

export interface BulkTagFailure {
  standardId: string;
  reason: string;
}

export interface BulkTagUpdateResult {
  successIds: string[];
  failed: BulkTagFailure[];
  skippedIds: string[];
}

/**
 * Technical state for one physical standard record. This is not a second
 * business identifier: the only user-facing identifier remains internal_id.
 */
export type StandardLifecycleStatus = 'ACTIVE' | 'RELEASED' | 'CLOSED';
export type StandardCodeRegistryStatus = 'ASSIGNED' | 'AVAILABLE' | 'CONFLICT';

export interface StandardCodeRegistry {
  id: string;
  internal_id: string;
  status: StandardCodeRegistryStatus;
  currentStandardId?: string;
  assignmentCount: number;
  /** Legacy raw registry rows are preserved and marked as aliases after migration. */
  migrationStatus?: 'MIGRATED';
  migratedTo?: string;
  migratedAt?: any;
  lastAssignedAt?: any;
  lastReleasedAt?: any;
  lastReleasedStandardId?: string;
  lastUpdated?: any;
}

/**
 * Immutable ownership-history event for one reusable internal code.
 *
 * `standard_code_registry` remains the current-state lock.  This record is
 * the append-only explanation of how that state was reached; it is never a
 * replacement business identifier and must not be edited or deleted.
 */
export type StandardCodeEventType = 'ASSIGNED' | 'RELEASED' | 'REASSIGNED' | 'RECONCILED';
export type StandardCodeEventSource =
  | 'CREATE'
  | 'IMPORT'
  | 'SINGLE_RELEASE'
  | 'RECALL'
  | 'RESTORE'
  | 'AUTO_REUSE'
  | 'RECONCILIATION';

export interface StandardCodeOwnershipSnapshot {
  standardId?: string;
  internalId: string;
  lifecycleStatus?: StandardLifecycleStatus | null;
  registryStatus?: StandardCodeRegistryStatus | null;
  registryStandardId?: string | null;
}

export interface StandardCodeEvent {
  id: string;
  eventId: string;
  operationId: string;
  internalId: string;
  standardId: string;
  assignmentSequence?: number | null;
  type: StandardCodeEventType;
  source: StandardCodeEventSource;
  reason: string;
  actorUid: string;
  actorName: string;
  createdAt?: any;
  before: StandardCodeOwnershipSnapshot;
  after: StandardCodeOwnershipSnapshot;
  runId?: string;
}

export type StandardCodeReleaseStatus = 'RELEASED' | 'RECONCILED' | 'ALREADY_RELEASED';

export interface StandardCodeReleaseResult {
  status: StandardCodeReleaseStatus;
  eventId?: string;
  operationId: string;
  internalId: string;
  standardId: string;
  message: string;
}

export type StandardCodeRecallItemStatus =
  | StandardCodeReleaseStatus
  | 'BLOCKED'
  | 'CHANGED_SINCE_SCAN'
  | 'FAILED'
  | 'EXCLUDED_SPECIAL_CODE';

export interface StandardCodeRecallItem {
  id: string;
  internalId: string;
  standardId: string;
  standardName: string;
  lotNumber?: string;
  lifecycleStatus?: StandardLifecycleStatus;
  registryStatus?: StandardCodeRegistryStatus | 'MISSING';
  registryStandardId?: string;
  workflowStatus: 'CLEAN' | 'OPEN' | 'UNKNOWN';
  status: StandardCodeRecallItemStatus;
  reason: string;
  operationId: string;
  eventId?: string;
  message?: string;
  completedAt?: any;
  affectedStandardIds?: string[];
}

export type StandardCodeRecallOutcomeState = 'CONFIRMED' | 'UNCONFIRMED';

export interface StandardCodeRecallExecutionResult extends StandardCodeRecallItem {
  completedAt?: any;
  outcomeState?: StandardCodeRecallOutcomeState;
  projectionPersisted?: boolean;
  errorCode?: string;
}

export type StandardCodeRecallStopReason =
  | 'NONE'
  | 'USER_REQUESTED'
  | 'RESOURCE_LIMIT';

export type StandardCodeRecallServerState =
  | 'PERSISTED'
  | 'UNCONFIRMED';

export interface StandardCodeRecallBatchOutcome {
  runId: string;
  results: StandardCodeRecallExecutionResult[];
  stopReason: StandardCodeRecallStopReason;
  serverState: StandardCodeRecallServerState;
  requiresReconciliation: boolean;
  canAutoRescan: boolean;
  targetCount: number;
  confirmedCount: number;
  unstartedCount: number;
  confirmedSuccessCount: number;
  confirmedBlockedCount: number;
  confirmedFailedCount: number;
  unconfirmedCount: number;
  unpersistedProjectionCount?: number;
  attemptTargetCount?: number;
  attemptedCount?: number;
  backfilledProjectionCount?: number;
  message: string;
}

export interface StandardCodeRecallSummary {
  hiddenStandards: number;
  uniqueCodes: number;
  eligibleCodes: number;
  toReconcile: number;
  alreadyReleased: number;
  blocked: number;
  excludedSpecial: number;
  released: number;
  failed: number;
}

export interface StandardCodeRecallReport {
  runId: string;
  generatedAt: number;
  items: StandardCodeRecallItem[];
  summary: StandardCodeRecallSummary;
}

export type StandardCodeRecallRunStatus =
  | 'SCANNING'
  | 'READY'
  | 'RUNNING'
  | 'STOPPED'
  | 'COMPLETED'
  | 'COMPLETED_WITH_BLOCKS';

export interface StandardCodeRecallRun {
  id: string;
  status: StandardCodeRecallRunStatus;
  reason: string;
  createdAt?: any;
  createdBy?: string;
  createdByName?: string;
  updatedAt?: any;
  releasedCount?: number;
  reconciledCount?: number;
  blockedCount?: number;
  failedCount?: number;
  totalCount?: number;
}

export type StandardInternalIdIssueKind =
  | 'MISSING'
  | 'INVALID_FORMAT'
  | 'NORMALIZABLE'
  | 'DUPLICATE_ACTIVE'
  | 'REGISTRY_MISMATCH'
  | 'REQUEST_REFERENCE'
  | 'USAGE_REFERENCE'
  | 'MISSING_REFERENCE'
  | 'PARENT_REFERENCE_MISMATCH'
  | 'REGISTRY_KEY_MISMATCH';

export interface StandardInternalIdSyncIssue {
  id: string;
  kind: StandardInternalIdIssueKind;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  collection: string;
  documentId: string;
  standardId?: string;
  internalId?: string;
  suggestedInternalId?: string;
  parentStandardId?: string;
  referencedStandardId?: string;
  rawDocumentId?: string;
  canonicalDocumentId?: string;
  blocking?: boolean;
  isCurrentLifecycle?: boolean;
  message: string;
  /** Plain-language explanation of what made this record unsafe or inconsistent. */
  detail?: string;
  /** Human-readable next step; may include suggestedInternalId when one is deterministic. */
  suggestion?: string;
  autoFixable: boolean;
}

export interface StandardInternalIdSyncChange {
  collection: string;
  documentId: string;
  field: string;
  before: unknown;
  after: unknown;
  reason: string;
}

export interface StandardInternalIdSyncSummary {
  totalIssues: number;
  blockingIssuesCount: number;
  safeChangesCount: number;
  manualIssuesCount: number;
  byCollection: Record<string, number>;
  byKind: Record<string, number>;
}

export interface StandardInternalIdApplySummary {
  totalChanges: number;
  totalDocuments: number;
  actualWrites: number;
  estimatedBatches: number;
  manualCount: number;
  safeCount: number;
  physicalStandardsCount: number;
  registryCount: number;
  requestsCount: number;
  usageCount: number;
  blockingIssuesCount: number;
  byCollection: Record<string, number>;
  byChangeType: {
    codeNormalization: number;
    searchKeyUpdate: number;
    manualCorrection: number;
    registrySync: number;
    snapshotUpdate: number;
    referenceRepair: number;
  };
}

export interface StandardCodeMigrationConfig {
  normalizedInvariantsVerified: boolean;
  verifiedAt: any;
  verifiedByUid: string;
  verifiedByName: string;
  schemaVersion: 1;
  stats: {
    totalScanned: number;
    activeAssigned: number;
    conflictsCount: number;
    unnormalizedCount: number;
  };
}

export interface StandardInternalIdSyncReport {
  scanId?: string;
  generatedAt: number;
  standardsCount: number;
  requestsCount: number;
  purchaseRequestsCount?: number;
  usageCount: number;
  nestedUsageCount?: number;
  registryCount: number;
  issues: StandardInternalIdSyncIssue[];
  safeChanges: StandardInternalIdSyncChange[];
  conflicts: StandardInternalIdSyncIssue[];
  blockingIssues?: StandardInternalIdSyncIssue[];
  summary?: StandardInternalIdSyncSummary;
}

export interface StandardInternalIdSyncBatch {
  id: string;
  status: 'APPLIED' | 'UNDONE';
  generatedAt: number;
  createdAt?: any;
  createdBy?: string;
  createdByName?: string;
  recordCount: number;
  changes: StandardInternalIdSyncChange[];
  undoneAt?: any;
  undoneBy?: string;
  undoneByName?: string;
}

export interface UsageLog {
  id?: string;
  date: string;
  user: string; 
  /** Stable identity of the employee attributed to this usage. */
  userId?: string;
  amount_used: number;
  unit?: string; // e.g. mg, ul
  /** Amount converted exactly once into normalized_unit (normally the standard unit). */
  normalized_amount?: number;
  normalized_unit?: string;
  purpose?: string; 
  timestamp?: number;
  
  // Extended Tracking (Added for global usage logs)
  standardId?: string;
  standardName?: string;
  lotNumber?: string;
  cas_number?: string;
  internalId?: string;
  manufacturer?: string;

  // Delta Sync & Soft Delete
  lastUpdated?: any;
  _isDeleted?: boolean;
  requestId?: string;
  isDepleted?: boolean;
  isBackfill?: boolean;
  backfilledAt?: number;
  backfilledByUid?: string;
  backfilledByName?: string;
  rolledBackAt?: number;
  rolledBackBy?: string;
}

export interface ReferenceStandard {
  id: string; 
  name: string; 
  
  // Tab 1: Identity & Pack
  internal_id?: string; // Manage Code (e.g. AA01)
  cas_number?: string;
  product_code?: string; // Catalog Code
  purity?: string; 
  chemical_name?: string;
  /** Canonical chemical identity; product concentration/solvent stays in name. */
  canonical_name?: string;
  /** First product name captured before controlled nomenclature cleanup. */
  original_name?: string;
  name_source?: 'supplier' | 'coa' | 'pubchem' | 'manual' | 'cleanup';
  cas_status?: 'valid' | 'missing' | 'placeholder' | 'date_corrupted' | 'annotated' | 'invalid';
  standard_form?: 'neat' | 'solution' | 'mixture' | 'isotope' | 'salt_or_hydrate';
  normalization_version?: string;
  normalization_batch_id?: string;
  normalized_at?: any;
  normalized_by?: string;
  manufacturer?: string; 
  pack_size?: string; 
  lot_number?: string; 

  // Tab 2: Stock & Storage
  initial_amount: number;
  current_amount: number;
  unit: string;
  location?: string; 
  storage_condition?: string; // FT, CT, RT...
  storage_status?: string; 
  
  // Tab 3: Docs & Expiry
  expiry_date?: string;   
  received_date?: string;
  date_opened?: string;   
  contract_ref?: string; 
  certificate_ref?: string; // URL
  
  // Search Optimization
  search_key?: string;
  search_tokens?: string[];
  lot_number_norm?: string;
  product_code_norm?: string;
  cas_number_norm?: string;

  // Technical lifecycle state. `internal_id` remains the sole business code.
  lifecycle_status?: StandardLifecycleStatus;
  internal_id_assigned_at?: any;
  internal_id_released_at?: any;
  internal_id_release_reason?: string;
  internal_id_assignment_sequence?: number;

  // Workflow Status
  status?: 'AVAILABLE' | 'IN_USE' | 'DEPLETED' | 'ACTIVE' | 'DELETED';
  current_holder?: string; // User ID or Name holding the standard
  current_holder_uid?: string; // User ID holding the standard
  current_request_id?: string; // ID of the active request
  has_pending_request?: boolean; // Flag if there is a pending borrowing request

  /** Canonical accumulated tag keys (sop:, target-group:, custom:). */
  sop_tags?: string[];
  /** UI-only derived secondary labels; never persisted to Firestore. */
  derivedDeviceCodes?: StandardDeviceCode[];
  /** UI-only method labels; canonical persisted values remain sop_tags. */
  derivedMethodLabels?: string[];

  restock_requested?: boolean; // Flag if purchased has been requested
  coa_requested_by?: string; // UID of user who requested CoA upload
  /** Retry-safe server recipient context for the most recent CoA completion event. */
  lastCoaNotificationEventId?: string;
  lastCoaRequestedByUid?: string;
  lastUpdated?: any;
  _isDeleted?: boolean;
}

export type PurchaseRequestStatus = 'PENDING' | 'ORDERED' | 'COMPLETED' | 'REJECTED';

export interface PurchaseRequest {
  id?: string;
  standardId: string;    // ID chuẩn gốc đã hết
  internalId?: string;   // Snapshot of the sole business code at request time
  standardName: string;
  manufacturer?: string; // Hãng hiện tại
  product_code?: string;
  lot_number?: string;
  
  requestedBy: string;   // UID nhân viên tạo
  requestedByName: string;
  requestDate: number;   // Timestamp
  
  priority: 'NORMAL' | 'HIGH';
  expectedAmount: string; // Số lượng cần
  
  // Khảo sát thêm từ NV
  preferred_manufacturer?: string; // Hãng cần mua
  required_level?: string;         // Yêu cầu cấp độ (VD: ISO17034)
  required_purity?: string;        // Yêu cầu độ tinh khiết (VD: > 99%)
  
  notes?: string;        // Lý do/Ghi chú thêm
  
  status: PurchaseRequestStatus;
  
  processedBy?: string;
  processedByName?: string;
  processedDate?: number;
}

export type StandardRequestStatus = 'PENDING_APPROVAL' | 'IN_PROGRESS' | 'PENDING_RETURN' | 'PENDING_DEPLETION' | 'COMPLETED' | 'REJECTED';

export interface StandardRequest {
  id?: string;
  standardId: string;
  internalId?: string;   // Snapshot of the sole business code at request time
  standardName: string;
  lotNumber?: string;
  
  requestedBy: string; // userId
  requestedByName: string;
  requestDate: number; // timestamp
  purpose: string;
  expectedAmount?: number;
  
  status: StandardRequestStatus;
  
  // Approval/Dispense
  approvedBy?: string;
  approvedByName?: string;
  approvalDate?: number;
  rejectionReason?: string;
  
  // Return/Depletion
  returnDate?: number;
  disposalReason?: string;
  receivedBy?: string;
  receivedByName?: string;

  /** Optional staff proposal when reporting a return. */
  sopTags?: string[];
  /** Final tag decision recorded by Admin for this return. */
  finalSopTags?: string[];
  tagMergeStatus?: StandardTagMergeStatus;
  tagMergeWarning?: string;
  
  // Usage tracking
  totalAmountUsed: number;
  /** Requester-reported cumulative usage; never trusted as the accounting aggregate. */
  reportedAmountUsed?: number;
  /** Unit paired with reportedAmountUsed. */
  reportedUnit?: string;
  /** Confirmed cumulative consumption, expressed in confirmedUnit. */
  confirmedAmountUsed?: number;
  confirmedUnit?: string;
  reportedDepleted?: boolean;
  /** Correlation key of the latest secure usage journal event. */
  lastUsageLogId?: string;
  usageLogs?: UsageLog[];

  // Historical backfill provenance
  isBackfill?: boolean;
  backfilledAt?: number;
  backfilledByUid?: string;
  backfilledByName?: string;
  
  createdAt?: number;
  updatedAt?: number;

  // Soft Delete / DeltaSync
  _isDeleted?: boolean;
  lastUpdated?: any;
  rolledBackAt?: number;
  rolledBackBy?: string;

  // UI mapping
  standardDetails?: ReferenceStandard;
}

export interface StandardsPage {
  items: ReferenceStandard[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

export interface ImportPreviewItem {
    raw: any;
    parsed: ReferenceStandard;
    logs: UsageLog[];
    isValid: boolean;
    mode?: 'CREATE' | 'UPDATE_SAFE' | 'RESTORE' | 'CONFLICT';
    errorMessage?: string;
    warnings?: string[];
    rowNumber?: number;
    sourceSheet?: string;
    presentFields?: (keyof ReferenceStandard)[];
    changes?: StandardImportFieldChange[];
}

export interface StandardImportFieldChange {
    field: keyof ReferenceStandard;
    label: string;
    before: string | number | boolean | null;
    after: string | number | boolean | null;
}

export interface StandardNameUpdate {
  standardId: string;
  name: string;
  chemicalName: string;
  /** Normalized CAS replacement. Omitted when the cleanup only changes nomenclature. */
  casNumber?: string;
  canonicalName?: string;
  originalName?: string;
  nameSource?: ReferenceStandard['name_source'];
  casStatus?: ReferenceStandard['cas_status'];
  standardForm?: ReferenceStandard['standard_form'];
  normalizationVersion?: string;
}

export interface StandardNameSnapshot {
  name: string;
  cas_number?: string;
  chemical_name?: string;
  canonical_name?: string;
  original_name?: string;
  name_source?: ReferenceStandard['name_source'];
  cas_status?: ReferenceStandard['cas_status'];
  standard_form?: ReferenceStandard['standard_form'];
  normalization_version?: string;
  normalization_batch_id?: string;
  normalized_at?: any;
  normalized_by?: string;
}

export interface StandardCleanupBatchChange {
  standardId: string;
  internalId?: string;
  before: StandardNameSnapshot;
  after: StandardNameSnapshot;
}

export interface StandardCleanupBatch {
  id: string;
  cas: string;
  status: 'APPLIED' | 'UNDONE';
  recordCount: number;
  changes: StandardCleanupBatchChange[];
  createdAt?: any;
  createdBy?: string;
  createdByName?: string;
  undoneAt?: any;
  undoneBy?: string;
  undoneByName?: string;
}

export interface ImportUsageLogPreviewItem {
    raw: any;
    standard: ReferenceStandard | null; // Null if standard not found
    log: UsageLog;
    isDuplicate: boolean;
    isValid: boolean;
    errorMessage?: string;
}

export interface CoaMatchItem {
    file: File;
    fileName: string;
    matchedStandard: ReferenceStandard | null;
    matchScore?: number;
    suggestedStandards?: { std: ReferenceStandard, score: number }[]; // Pre-sorted list with scores
    status: 'pending' | 'uploading' | 'success' | 'error';
    progress?: number;
    uploadError?: string;
}
