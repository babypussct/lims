import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import {
  PREP_LAUNCHER_MODES,
  analyzeTraceabilityLauncherInput,
  buildDocumentsLaunchRoute,
  buildLauncherResultBatches,
  evaluateStandardLauncherActions,
  filterLauncherDriveItems,
  filterLauncherSops,
  matchSampleBatchesForTraceability,
  matchStandardsForLauncher,
  parseStandardQrCapture,
  parseTraceabilityQrCapture
} from './workspace-launcher.utils';
import {
  DOCUMENTS_ROOT_FOLDER_ID,
  DOCUMENTS_ROOT_FOLDER_NAME,
  DRIVE_FOLDER_MIME_TYPE,
  DriveItem,
  isPdfDriveItem,
  isValidDriveFolderId
} from '../documents/document-viewer.models';
import { parseDocumentsFolderPath, resolvePendingPdfPreview } from '../documents/document-viewer.utils';
import type { Request } from '../../core/models/request.model';
import type { Sop } from '../../core/models/sop.model';
import type { ReferenceStandard, StandardRequest } from '../../core/models/standard.model';

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('Phase 3 Guided Launcher behavioral logic', () => {
  const nowMs = new Date(2026, 11, 8, 10, 0, 0).getTime();

  it('filters active SOPs with Vietnamese diacritic folding and preserves manual-only flags', () => {
    const sops = [
      { id: 'sop-1', name: 'Định lượng thuốc BVTV GC-MS/MS', ref: 'QT-914', category: 'Dư lượng', isManualOnly: false, targets: [{ name: 'A' }] },
      { id: 'sop-2', name: 'Quy trình thủ công đặc thù', ref: 'QT-MAN', category: 'Đặc thù', isManualOnly: true, targets: [] },
      { id: 'sop-3', name: 'Quy trình lưu trữ cũ', ref: 'QT-OLD', isArchived: true }
    ] as unknown as Sop[];

    const all = filterLauncherSops(sops, '');
    assert.deepEqual(all.map(s => s.id), ['sop-1', 'sop-2']);
    assert.equal(all.find(s => s.id === 'sop-2')?.isManualOnly, true);

    const matched = filterLauncherSops(sops, 'thu cong');
    assert.deepEqual(matched.map(s => s.id), ['sop-2']);
  });

  it('parses standard QR payloads and detects single vs ambiguous exact matches', () => {
    assert.equal(parseStandardQrCapture('STD-2026-01'), 'STD-2026-01');
    assert.equal(parseStandardQrCapture('https://lab.test/#/standards/std-42'), 'std-42');
    assert.equal(parseStandardQrCapture('https://lab.test/standards?search=CZ05'), 'CZ05');
    assert.equal(parseStandardQrCapture('   '), '');

    const standards = [
      { id: 'std-1', name: 'Atrazine', internal_id: 'CZ05', lot_number: 'LOT-A', status: 'AVAILABLE' },
      { id: 'std-2', name: 'Atrazine Lot 2', internal_id: 'CZ05', lot_number: 'LOT-B', status: 'AVAILABLE' },
      { id: 'std-3', name: 'Deleted Lot', internal_id: 'CZ05', status: 'DELETED' }
    ] as ReferenceStandard[];

    const ambiguous = matchStandardsForLauncher(standards, 'CZ05');
    assert.equal(ambiguous.exactMatches.length, 2);
    assert.equal(ambiguous.ambiguousExact, true);

    const unique = matchStandardsForLauncher(standards, 'LOT-A');
    assert.equal(unique.exactMatches.length, 1);
    assert.equal(unique.ambiguousExact, false);
    assert.equal(unique.exactMatches[0].id, 'std-1');

    const midWord = matchStandardsForLauncher([
      {
        id: 'std-24d',
        name: '2,4-Dichlorophenoxyacetic acid',
        chemical_name: '2,4-Dichlorophenoxyacetic acid',
        manufacturer: 'Dr. Ehrenstorfer',
        status: 'AVAILABLE'
      } as ReferenceStandard
    ], 'Dichlorophenoxyacetic');
    assert.equal(midWord.matches.length, 1);
    assert.equal(midWord.matches[0].id, 'std-24d');
  });

  it('enforces specific STANDARD_REQUEST permission, Audit Mode, availability, and FEFO eligibility', () => {
    const goodLot = {
      id: 'std-ok',
      name: 'Atrazine',
      internal_id: 'CZ10',
      status: 'AVAILABLE',
      current_amount: 100,
      expiry_date: '2027-12-31'
    } as ReferenceStandard;

    const expiredLot = {
      ...goodLot,
      id: 'std-exp',
      expiry_date: '2020-01-01'
    } as ReferenceStandard;

    // Approver without STANDARD_REQUEST permission cannot create a borrow request
    const approveOnlyContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (p: string) => p === PERMISSIONS.STANDARD_APPROVE || p === PERMISSIONS.STANDARD_VIEW
    };
    const approveOnlyEval = evaluateStandardLauncherActions(goodLot, [], approveOnlyContext);
    assert.equal(approveOnlyEval.canBorrow, false);
    assert.equal(approveOnlyEval.showBorrow, false);
    assert.equal(approveOnlyEval.canViewDetail, true);

    // Audit Mode hides borrow and usage log even if STANDARD_REQUEST was inherited
    const auditContext = {
      isAdmin: false,
      isStandardAuditMode: true,
      hasPermission: (p: string) =>
        p === PERMISSIONS.STANDARD_AUDIT_VIEW ||
        p === PERMISSIONS.STANDARD_REQUEST ||
        p === PERMISSIONS.STANDARD_LOG_VIEW
    };
    const auditEval = evaluateStandardLauncherActions(goodLot, [], auditContext);
    assert.equal(auditEval.canBorrow, false);
    assert.equal(auditEval.showBorrow, false);
    assert.equal(auditEval.showUsageLog, false);
    assert.equal(auditEval.canViewDetail, true);

    // Technician with STANDARD_REQUEST on eligible lot
    const techContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (p: string) =>
        p === PERMISSIONS.STANDARD_REQUEST ||
        p === PERMISSIONS.STANDARD_VIEW ||
        p === PERMISSIONS.STANDARD_LOG_VIEW
    };
    const eligibleEval = evaluateStandardLauncherActions(goodLot, [], techContext);
    assert.equal(eligibleEval.canBorrow, true);
    assert.equal(eligibleEval.showBorrow, true);
    assert.deepEqual(eligibleEval.borrowRoute, {
      commands: ['/standard-requests'],
      queryParams: { action: 'request', standardId: 'std-ok' }
    });

    // Active pending request blocks borrowing
    const activeReqs = [{
      id: 'req-1',
      standardId: 'std-ok',
      standardName: 'Atrazine',
      requestedBy: 'u2',
      requestedByName: 'Binh',
      requestDate: nowMs,
      purpose: 'Run',
      status: 'PENDING_APPROVAL'
    }] as StandardRequest[];
    const busyEval = evaluateStandardLauncherActions(goodLot, activeReqs, techContext);
    assert.equal(busyEval.canBorrow, false);
    assert.ok(busyEval.borrowDisabledReason);

    // A technician only sees their own request history. The lot flag is shared.
    const sharedPending = evaluateStandardLauncherActions(
      { ...goodLot, has_pending_request: true }, [], techContext
    );
    assert.equal(sharedPending.showBorrow, true);
    assert.equal(sharedPending.canBorrow, false);
    assert.ok(sharedPending.borrowDisabledReason);

    const adminAudit = evaluateStandardLauncherActions(goodLot, [], {
      ...auditContext, isAdmin: true
    });
    assert.equal(adminAudit.showBorrow, false);
    assert.equal(adminAudit.canBorrow, false);

    // Expired lot fails FEFO candidate check
    const expiredEval = evaluateStandardLauncherActions(expiredLot, [], techContext);
    assert.equal(expiredEval.canBorrow, false);
    assert.ok(expiredEval.borrowDisabledReason);
  });

  it('routes results launcher batches to edit vs view based on capability, lock owner, and completion', () => {
    const runs = [
      { id: 'r-open', sopId: 's1', sopName: 'SOP A', items: [], status: 'approved', timestamp: nowMs - 3000, createdByUid: 'u1' },
      { id: 'r-locked-other', sopId: 's1', sopName: 'SOP Locked', items: [], status: 'draft', timestamp: nowMs - 1000, lockedBy: 'other@lab.test', lockedByName: 'Minh', lockedAt: nowMs - 1000 },
      { id: 'r-locked-me', sopId: 's2', sopName: 'SOP Mine', items: [], status: 'draft', timestamp: nowMs - 2000, lockedBy: 'me@lab.test', lockedByName: 'An', lockedAt: nowMs - 1000 },
      { id: 'r-done', sopId: 's2', sopName: 'SOP Done', items: [], status: 'completed', timestamp: nowMs - 500, createdByUid: 'u1' }
    ] as Request[];

    // Editable user
    const editorBatches = buildLauncherResultBatches({
      approvedRequests: runs,
      rawQuery: '',
      uid: 'u1',
      displayName: 'An',
      userEmail: 'me@lab.test',
      editCapability: { isManager: false, canRunBatch: true, permissions: ['batch_run'] },
      localDraftIds: new Set(['r-locked-me']),
      nowMs
    });

    // Completed batch excluded when query is empty; local draft ranked first
    assert.deepEqual(editorBatches.map(b => b.id), ['r-locked-me', 'r-open', 'r-locked-other']);
    assert.deepEqual(editorBatches[0].commands, ['/results', 'r-locked-me']);
    assert.equal(editorBatches[0].mode, 'edit');
    assert.deepEqual(editorBatches[1].commands, ['/results', 'r-open']);
    assert.equal(editorBatches[1].mode, 'edit');
    // Batch locked by someone else routes to read-only view!
    assert.deepEqual(editorBatches[2].commands, ['/results-view', 'r-locked-other']);
    assert.equal(editorBatches[2].mode, 'view');
    assert.equal(editorBatches[2].lockedByOther, true);

    // View-only user (no batch_run) routes ALL batches to /results-view
    const viewerBatches = buildLauncherResultBatches({
      approvedRequests: runs,
      rawQuery: 'SOP Done',
      uid: 'u1',
      displayName: 'An',
      userEmail: 'me@lab.test',
      editCapability: { isManager: false, canRunBatch: false, permissions: ['sop_view'] },
      localDraftIds: new Set(),
      nowMs
    });
    assert.equal(viewerBatches.length, 1);
    assert.deepEqual(viewerBatches[0].commands, ['/results-view', 'r-done']);
    assert.equal(viewerBatches[0].mode, 'view');

    const viewerOpen = buildLauncherResultBatches({
      approvedRequests: runs,
      rawQuery: 'SOP A',
      uid: 'u1',
      displayName: 'An',
      userEmail: 'me@lab.test',
      editCapability: { isManager: false, canRunBatch: false, permissions: ['sop_view'] },
      localDraftIds: new Set(),
      nowMs
    });
    assert.deepEqual(viewerOpen[0].commands, ['/results-view', 'r-open']);
    assert.equal(viewerOpen[0].statusLabel, 'Chỉ xem');
  });

  it('covers all 5 SmartPrep modes in PREP_LAUNCHER_MODES', () => {
    assert.deepEqual(
      PREP_LAUNCHER_MODES.map(m => m.id),
      ['target', 'concentration', 'series', 'spike', 'result_conversion']
    );
  });
});

describe('Phase 3 target module contracts & lifecycle safety', () => {
  it('smart-batch waits for activeSops(), clears sopId query param, and uses updateBlockForcedSop()', () => {
    const src = read('../batch/smart-batch.component.ts');
    assert.match(src, /params\.get\('sopId'\)/);
    assert.match(src, /if \(!pendingSopId \|\| sops\.length === 0\) return;/);
    assert.match(src, /queryParams:\s*\{\s*sopId:\s*null\s*\}/);
    assert.match(src, /replaceUrl:\s*true/);
    assert.match(src, /this\.updateBlockForcedSop\(0,\s*targetSop\.id\)/);
  });

  it('smart-prep validates mode via existing setCalcModeFromTask() / setCalcMode()', () => {
    const src = read('../preparation/smart-prep.component.ts');
    assert.match(src, /params\.get\('mode'\)/);
    assert.match(src, /this\.setCalcModeFromTask\(mode\)/);
  });

  it('standard-requests validates STANDARD_REQUEST, Audit Mode, availability and FEFO one-shot before opening drawer', () => {
    const src = read('../standards/requests/standard-requests.component.ts');
    const drawer = read('../standards/requests/components/create-request-drawer.component.ts');
    assert.match(src, /params\.get\('action'\) === 'request'/);
    assert.match(src, /!pending \|\| !this\.auth\.isAuthReady\(\) \|\| !this\.auth\.currentUser\(\)/);
    assert.match(src, /!pending\.standardId && \(this\.isLoading\(\) \|\| !this\.standardsReady\(\)\)/);
    assert.match(src, /this\.auth\.hasPermission\(PERMISSIONS\.STANDARD_REQUEST\) && !this\.auth\.isStandardAuditMode\(\)/);
    assert.match(src, /this\.availableStandards\(\)\.some\(s => s\.id === target\.id\)/);
    assert.match(src, /isFefoCandidate\(target\)/);
    assert.match(src, /queryParams:\s*\{\s*action:\s*null,\s*standardId:\s*null\s*\}/);
    assert.match(src, /replaceUrl:\s*true/);
    assert.match(drawer, /initialStandardId/);
    assert.match(drawer, /this\.isSelectable\(match\)/);
  });

  it('validates a targeted lot on the server independently of the bounded cache and guards account switches', () => {
    const requests = read('../standards/requests/standard-requests.component.ts');
    const cache = read('../standards/services/standard-cache.service.ts');
    assert.match(cache, /async getStandardForBorrow[\s\S]*?await getDocFromServer\(ref\)/);
    assert.match(cache, /if \(scope !== this\.auth\.getDeltaCacheScope\(\)\) return null/);
    assert.match(requests, /await this\.stdService\.getStandardForBorrow\(standardId\)/);
    assert.match(requests, /if \(!isCurrent\(\) \|\| !canCreateRequest\(\)\) return/);
    assert.match(requests, /generation === this\.launcherLookupGeneration && this\.auth\.currentUser\(\)\?\.uid === uid/);
    assert.match(requests, /JSON\.stringify\(\[this\.auth\.getDeltaCacheScope\(\), user\.uid, isAdmin\]\)/);
    assert.match(requests, /this\.launcherStandard = target/);
    assert.match(requests, /pinned && !stds\.some\(s => s\.id === pinned\.id\)/);
    assert.match(requests, /!s\.has_pending_request/);
  });

  it('uses bounded on-demand search and targeted QR code lookup without scanning the complete catalogue', () => {
    const modal = read('./workspace-launcher-modal.component.ts');
    assert.doesNotMatch(modal, /getCompleteCatalogue\(/);
    assert.doesNotMatch(modal, /fetchAllAndCache\(/);
    assert.match(modal, /this\.stdService\.searchOperationalStandards\(/);
    const capture = modal.slice(modal.indexOf('private handleCapturedStandardCode'), modal.indexOf('  onQueryChange('));
    assert.match(capture, /this\.pendingQrCode = parsed;/);
    assert.match(capture, /this\.stdService\.lookupStandardByCode\(parsed,\s*\{\s*forceRefresh\s*\}\)/);
    assert.match(capture, /this\.pendingQrCode !== parsed/);
    assert.match(capture, /match\.exactMatches\.length === 1 && match\.authoritative && !match\.truncated && !match\.ambiguousExact/);
    assert.match(capture, /match\.uniquenessWarning/);
    assert.match(capture, /match\.ambiguousExact/);
    const rescan = modal.slice(modal.indexOf('startQrScan()'), modal.indexOf('private handleCapturedStandardCode'));
    assert.match(rescan, /this\.pendingQrCode = null/);
    assert.match(rescan, /this\.selectedStandardId\.set\(null\)/);
  });

  it('checks and writes the shared pending flag within the request transaction', () => {
    const service = read('../standards/services/standard-request.service.ts');
    const create = service.slice(service.indexOf('async createRequest('));
    assert.match(create, /await runTransaction[\s\S]*?transaction\.get\(stdRef\)[\s\S]*?if \(standard\.has_pending_request\)[\s\S]*?has_pending_request: true/);
    assert.match(create, /this\.publishStandardCacheProjection\(standardCacheProjection\);[\s\S]*?this\.notificationCenter\.publishActivityProjection/);
  });

  it('result-list applies sopId after restoreState(), clears conflicting filters, and resets to page 1', () => {
    const src = read('../results/result-list.component.ts');
    assert.match(src, /this\.restoreState\(\);\s*this\.stateRestored\.set\(true\);/);
    assert.match(src, /if \(!sopId \|\| !this\.stateRestored\(\)\) return;/);
    assert.match(src, /this\.selectedSopId\.set\(sopId\);/);
    assert.match(src, /this\.currentPage\.set\(1\);/);
    assert.match(src, /queryParams:\s*\{\s*sopId:\s*null\s*\}/);
  });

  it('launcher modal cleans up QR capture, guards stale sessions/account switches, and mounts lazily on dashboard', () => {
    const modalTs = read('./workspace-launcher-modal.component.ts');
    const modalHtml = read('./workspace-launcher-modal.component.html');
    const homeHtml = read('./workspace-home.component.html');

    assert.match(modalTs, /private activeUid: string \| null = this\.auth\.currentUser\(\)\?\.uid \|\| null/);
    assert.match(modalTs, /this\.qrCaptureDispose = this\.qrService\.startScanForCapture\(/);
    assert.match(modalTs, /this\.disposeQrCapture\(\)/);
    assert.match(modalTs, /sessionId !== this\.launcherSessionId/);
    assert.match(modalTs, /!== expectedUid/);
    assert.match(modalHtml, /<app-modal-shell\b/);
    assert.match(modalHtml, /openDirectModule\(\)/);
    assert.match(modalHtml, /Quét lại/);
    assert.match(homeHtml, /@if \(activeLauncher\(\)\)\s*\{\s*<app-workspace-launcher-modal/);
  });
});

describe('Phase 4 Milestone 1: Documents & Traceability Launchers', () => {
  const nowMs = new Date(2026, 11, 8, 10, 0, 0).getTime();
  const documentsRoot = { id: DOCUMENTS_ROOT_FOLDER_ID, name: DOCUMENTS_ROOT_FOLDER_NAME };
  const monthFolder = { id: 'subFolder_20261208', name: 'Tháng 12.2026' };

  it('validates Drive folder IDs and sorts/filters launcher Drive items (folders first, newest first, diacritic-insensitive)', () => {
    assert.equal(isValidDriveFolderId(DOCUMENTS_ROOT_FOLDER_ID), true);
    assert.equal(isValidDriveFolderId('folder_2026-12'), true);
    assert.equal(isValidDriveFolderId('../bad'), false);
    assert.equal(isValidDriveFolderId('short'), false);

    const items: DriveItem[] = [
      { id: 'file-old', name: 'Phiếu giao nhận 26-0400.pdf', mimeType: 'application/pdf', modifiedTime: '2026-12-01T08:00:00Z' },
      { id: 'folder-old', name: 'Tháng 11-2026', mimeType: DRIVE_FOLDER_MIME_TYPE, modifiedTime: '2026-11-30T08:00:00Z' },
      { id: 'file-new', name: 'Phiếu giao nhận 26-0451.pdf', mimeType: 'application/pdf', modifiedTime: '2026-12-08T08:00:00Z' },
      { id: 'folder-new', name: 'Tháng 12-2026', mimeType: DRIVE_FOLDER_MIME_TYPE, modifiedTime: '2026-12-08T09:00:00Z' }
    ];

    const all = filterLauncherDriveItems(items, '');
    assert.deepEqual(all.map(e => e.id), ['folder-new', 'folder-old', 'file-new', 'file-old']);
    assert.equal(all[0].isFolder, true);
    assert.equal(all[2].isFolder, false);

    const searched = filterLauncherDriveItems(items, 'phieu giao nhan 26-0451');
    assert.deepEqual(searched.map(e => e.id), ['file-new']);
  });

  it('builds /documents launch routes for root, subfolders, and file pre-filled filters', () => {
    assert.deepEqual(
      buildDocumentsLaunchRoute([documentsRoot]),
      {
        commands: ['/documents'],
        queryParams: { folderId: DOCUMENTS_ROOT_FOLDER_ID }
      }
    );

    assert.deepEqual(
      buildDocumentsLaunchRoute([documentsRoot, monthFolder], 'PGN-26-0451.pdf'),
      {
        commands: ['/documents'],
        queryParams: {
          folderId: 'subFolder_20261208',
          folderName: 'Tháng 12.2026',
          q: 'PGN-26-0451.pdf'
        }
      }
    );
  });

  it('restores all breadcrumbs and the file filter when launching a nested Drive folder', () => {
    const deliveryFolder = { id: 'delivery_20261207', name: 'chuyenmau07_12_2026' };
    const folderStack = [documentsRoot, monthFolder, deliveryFolder];
    const { queryParams } = buildDocumentsLaunchRoute(folderStack, 'Chi_tieu_kem_theo_07122026.pdf');
    assert.ok(queryParams);
    assert.equal(queryParams['folderId'], deliveryFolder.id);
    assert.equal(queryParams['q'], 'Chi_tieu_kem_theo_07122026.pdf');
    assert.deepEqual(parseDocumentsFolderPath(queryParams['folderPath'], queryParams['folderId']), folderStack);

    assert.equal(parseDocumentsFolderPath(queryParams['folderPath'], monthFolder.id), null);
    assert.equal(parseDocumentsFolderPath(JSON.stringify([monthFolder, monthFolder, deliveryFolder]), deliveryFolder.id), null);
    assert.equal(parseDocumentsFolderPath(JSON.stringify([{ ...monthFolder, id: '../bad' }, deliveryFolder]), deliveryFolder.id), null);
    assert.equal(parseDocumentsFolderPath('[', deliveryFolder.id), null);
  });

  it('distinguishes preferred traceability record IDs/URLs from raw sample codes', () => {
    const trc = analyzeTraceabilityLauncherInput('TRC-2026-001');
    assert.equal(trc.preferredRecord, true);
    assert.equal(trc.recordCode, 'TRC-2026-001');

    const req = analyzeTraceabilityLauncherInput('REQ-9911');
    assert.equal(req.preferredRecord, true);
    assert.equal(req.recordCode, 'REQ-9911');

    const url = analyzeTraceabilityLauncherInput('https://nafiqpm6.vercel.app/traceability/LOG-12345');
    assert.equal(url.preferredRecord, true);
    assert.equal(url.recordCode, 'LOG-12345');

    const rawSample = analyzeTraceabilityLauncherInput('26-0451');
    assert.equal(rawSample.preferredRecord, false);
    assert.equal(rawSample.recordCode, null);

    assert.deepEqual(parseTraceabilityQrCapture('TRC-2026-001'), { kind: 'record', code: 'TRC-2026-001' });
    assert.deepEqual(parseTraceabilityQrCapture('26-0451'), { kind: 'sample_or_text', value: '26-0451' });
    assert.deepEqual(parseTraceabilityQrCapture('   '), { kind: 'invalid' });
  });

  it('matches sample batches for traceability, ranks exact hits first, and enforces Audit Mode & SOP_VIEW permissions', () => {
    const approvedRequests = [
      {
        id: 'batch-partial',
        sopId: 'sop-1',
        sopName: 'SOP Kháng sinh',
        items: [],
        sampleList: ['26-04510', '26-04511'],
        user: 'KTV Minh',
        status: 'approved',
        timestamp: nowMs
      },
      {
        id: 'batch-exact',
        sopId: 'sop-2',
        sopName: 'SOP Thuốc BVTV',
        items: [],
        sampleList: ['26-0450', '26-0451'],
        user: 'KTV An',
        status: 'approved',
        timestamp: nowMs - 5000
      }
    ] as Request[];

    const techContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (p: string) => p === PERMISSIONS.SOP_VIEW
    };

    const hits = matchSampleBatchesForTraceability(approvedRequests, '26-0451', techContext);
    assert.deepEqual(hits.map(h => h.id), ['batch-exact', 'batch-partial']);
    assert.deepEqual(hits[0].traceRoute, ['/traceability', 'batch-exact']);
    assert.deepEqual(hits[0].viewResultRoute, ['/results-view', 'batch-exact']);
    assert.deepEqual(hits[0].matchedSamples, ['26-0451']);

    // Short queries (< 2 chars) do not trigger noisy matches
    assert.deepEqual(matchSampleBatchesForTraceability(approvedRequests, '2', techContext), []);

    // Audit Mode hides internal batch/sample search completely
    const auditContext = {
      isAdmin: false,
      isStandardAuditMode: true,
      hasPermission: (p: string) => p === PERMISSIONS.SOP_VIEW || p === PERMISSIONS.STANDARD_AUDIT_VIEW
    };
    assert.deepEqual(matchSampleBatchesForTraceability(approvedRequests, '26-0451', auditContext), []);

    // Users without SOP_VIEW cannot search batches
    const invOnlyContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (p: string) => p === PERMISSIONS.INVENTORY_VIEW
    };
    assert.deepEqual(matchSampleBatchesForTraceability(approvedRequests, '26-0451', invOnlyContext), []);
  });

  it('enforces Documents query-param contract, 6 Quick Start cards, lazy Drive loading, and bundle boundaries', () => {
    const docsTs = read('../documents/documents.component.ts');
    const modalTs = read('./workspace-launcher-modal.component.ts');
    const modalHtml = read('./workspace-launcher-modal.component.html');
    const homeTs = read('./workspace-home.component.ts');
    const homeHtml = read('./workspace-home.component.html');

    // Documents consumes and clears launcher parameters while preserving the filter across loadFolder().
    assert.match(docsTs, /this\.restoreNavigationState\(\);\s*const initialParams/);
    assert.match(docsTs, /this\.loadFolder\(this\.currentFolderId\(\),\s*false,\s*initialLauncher\.hasQuery,\s*initialLauncher\.previewFileId\)/);
    assert.match(docsTs, /if \(!preserveSearch\)\s*\{\s*this\.searchInputValue\.set\(''\);\s*this\.searchTerm\.set\(''\);\s*\}/);
    assert.match(docsTs, /isValidDriveFolderId\(rawFolderId\)/);
    assert.match(docsTs, /isValidDriveItemId\(rawPreviewFileId\)/);
    assert.match(docsTs, /parseDocumentsFolderPath\(rawFolderPath, rawFolderId\);\s*if \(folderPath\) \{\s*this\.folderStack\.set\(folderPath\)/);
    assert.match(docsTs, /queryParams:\s*\{\s*folderId:\s*null,\s*folderName:\s*null,\s*folderPath:\s*null,\s*q:\s*null,\s*previewFileId:\s*null\s*\}/);
    assert.match(docsTs, /replaceUrl:\s*true/);
    assert.match(docsTs, /if \(this\.queryParamsSub\) this\.queryParamsSub\.unsubscribe\(\)/);

    // Launcher modal cleans up AbortController, supports QR for traceability, shows folder scope & exact empty message
    assert.match(modalTs, /this\.abortDocRequest\(\)/);
    assert.match(modalTs, /this\.docAbortController\.abort\(\)/);
    assert.match(modalTs, /handleCapturedTraceabilityCode/);
    assert.match(modalTs, /buildDocumentsLaunchRoute\(\[\.\.\.this\.docFolderStack\(\), \{ id: folderId, name: folderName \}\]\)/);
    assert.match(modalTs, /buildDocumentsLaunchRoute\(\s*this\.docFolderStack\(\),\s*entry\.name,\s*entry\.isPdf \? entry\.id : undefined\s*\)/);
    assert.match(modalTs, /buildDocumentsLaunchRoute\(this\.docFolderStack\(\), this\.query\(\)\)/);
    assert.doesNotMatch(modalTs, /DocumentsComponent/);
    assert.match(modalHtml, /Đang lọc theo tên tệp\/thư mục trong:/);
    assert.match(modalHtml, /Không tìm thấy trong các mẻ gần đây đã tải\./);
    assert.doesNotMatch(modalHtml, /Thử tra cứu trực tiếp mã này/);
    assert.match(modalHtml, /kind === 'standards' \|\| kind === 'traceability'/);

    // WorkspaceHome has 6 separate Quick Start cards including Phiếu giao nhận mẫu & Truy xuất nguồn gốc, zero AG Grid/DocumentsComponent import
    assert.doesNotMatch(homeTs, /DocumentsComponent/);
    assert.doesNotMatch(homeTs, /ag-grid/i);
    assert.match(homeTs, /title:\s*'Phiếu giao nhận mẫu'[\s\S]*?launcherKind:\s*'documents'/);
    assert.match(homeTs, /title:\s*'Truy xuất nguồn gốc'[\s\S]*?launcherKind:\s*'traceability'/);
    assert.match(homeTs, /\.slice\(0,\s*6\)/);
    assert.match(homeHtml, /lg:grid-cols-3/);
  });

  it('opens traceability QR records directly and only offers sample matching to users with access', () => {
    const modalTs = read('./workspace-launcher-modal.component.ts');
    const qrHandler = modalTs.slice(modalTs.indexOf('private handleCapturedTraceabilityCode('), modalTs.indexOf('  onQueryChange('));
    assert.match(qrHandler, /if \(parsed\.kind === 'record'\) \{\s*this\.launchTraceRecord\(parsed\.code\);\s*return;\s*\}/);
    assert.match(qrHandler, /if \(!this\.canSearchSampleBatches\(\)\) \{\s*this\.qrNotice\.set\(\{\s*tone: 'warning',[\s\S]*Hãy nhập mã hồ sơ hoặc quét QR truy xuất\.[\s\S]*\} else \{\s*this\.qrNotice\.set\(\{\s*tone: 'info'/);
  });
});

describe('Phase 4 Milestone 2: Direct PDF Preview from Documents Launcher', () => {
  const documentsRoot = { id: DOCUMENTS_ROOT_FOLDER_ID, name: DOCUMENTS_ROOT_FOLDER_NAME };
  const monthFolder = { id: 'subFolder_20261208', name: 'Tháng 12.2026' };
  const deliveryFolder = { id: 'delivery_20261207', name: 'chuyenmau07_12_2026' };

  it('classifies PDF files accurately and attaches previewFileId only for valid PDF IDs', () => {
    assert.equal(isPdfDriveItem({ name: 'Phieu.pdf', mimeType: 'application/pdf' }), true);
    assert.equal(isPdfDriveItem({ name: 'PHIEU.PDF', mimeType: 'application/octet-stream' }), true);
    assert.equal(isPdfDriveItem({ name: 'Bang_tong_hop.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), false);
    assert.equal(isPdfDriveItem({ name: 'Folder.pdf', mimeType: DRIVE_FOLDER_MIME_TYPE }), false);

    const items: DriveItem[] = [
      { id: 'pdf_file_0001', name: 'Phieu_giao_nhan.pdf', mimeType: 'application/pdf', modifiedTime: '2026-12-08T08:00:00Z' },
      { id: 'xlsx_file_001', name: 'Danh_sach.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', modifiedTime: '2026-12-08T07:00:00Z' },
      { id: 'folder_00001', name: 'Thư mục.pdf', mimeType: DRIVE_FOLDER_MIME_TYPE, modifiedTime: '2026-12-08T09:00:00Z' }
    ];
    const entries = filterLauncherDriveItems(items, '');
    assert.equal(entries.find(e => e.id === 'pdf_file_0001')?.isPdf, true);
    assert.equal(entries.find(e => e.id === 'xlsx_file_001')?.isPdf, false);
    assert.equal(entries.find(e => e.id === 'folder_00001')?.isPdf, false);

    const pdfRoute = buildDocumentsLaunchRoute(
      [documentsRoot, monthFolder, deliveryFolder],
      'Phieu_giao_nhan.pdf',
      'pdf_file_0001'
    );
    assert.equal(pdfRoute.queryParams?.['previewFileId'], 'pdf_file_0001');
    assert.equal(pdfRoute.queryParams?.['q'], 'Phieu_giao_nhan.pdf');
    assert.equal(pdfRoute.queryParams?.['folderId'], deliveryFolder.id);
    assert.ok(pdfRoute.queryParams?.['folderPath']);

    const invalidPreviewRoute = buildDocumentsLaunchRoute(
      [documentsRoot, monthFolder],
      'Phieu_giao_nhan.pdf',
      '../bad'
    );
    assert.equal(invalidPreviewRoute.queryParams?.['previewFileId'], undefined);
  });

  it('resolves exact PDF by Drive ID even when duplicate filenames exist, and reports missing/non-PDF cleanly', () => {
    const items: DriveItem[] = [
      { id: 'pdf_dup_first', name: 'Chi_tieu.pdf', mimeType: 'application/pdf', size: '1000' },
      { id: 'pdf_dup_second', name: 'Chi_tieu.pdf', mimeType: 'application/pdf', size: '2500' },
      { id: 'xlsx_item_01', name: 'Ket_qua.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { id: 'folder_item1', name: 'Subfolder', mimeType: DRIVE_FOLDER_MIME_TYPE }
    ];

    const second = resolvePendingPdfPreview(items, 'pdf_dup_second');
    assert.equal(second.status, 'open');
    if (second.status === 'open') {
      assert.equal(second.item.id, 'pdf_dup_second');
      assert.equal(second.item.size, '2500');
    }

    const missing = resolvePendingPdfPreview(items, 'deleted_pdf_999');
    assert.equal(missing.status, 'missing');
    if (missing.status === 'missing') {
      assert.match(missing.message, /di chuyển hoặc xóa/);
    }

    const folderTarget = resolvePendingPdfPreview(items, 'folder_item1');
    assert.equal(folderTarget.status, 'missing');

    const nonPdf = resolvePendingPdfPreview(items, 'xlsx_item_01');
    assert.equal(nonPdf.status, 'unsupported');
  });

  it('enforces one-shot auto-preview, zero extra Drive reads, folder-switch cancellation, and filter preservation on close', () => {
    const docsTs = read('../documents/documents.component.ts');

    // Reuses cached and fresh folder lists without calling getFileMetadata()
    assert.doesNotMatch(docsTs, /getFileMetadata/);
    assert.match(docsTs, /this\.files\.set\(cached\);[\s\S]*?this\.consumePendingLauncherPreview\(folderId, requestId, cached\)/);
    assert.match(docsTs, /this\.files\.set\(items\);[\s\S]*?this\.consumePendingLauncherPreview\(folderId, requestId, items\)/);

    // Invalidates pending preview when folder/request changes, offline occurs, or component destroys
    assert.match(docsTs, /!pending \|\| pending\.folderId !== folderId \|\| pending\.requestId !== requestId \|\| this\.currentFolderId\(\) !== folderId/);
    assert.match(docsTs, /this\.pendingLauncherPreview = null;/);
    assert.match(docsTs, /this\.offlineListener = \(\) => \{[\s\S]*?this\.pendingLauncherPreview = null;/);
    assert.match(docsTs, /ngOnDestroy\(\) \{[\s\S]*?this\.pendingLauncherPreview = null;/);

    // Closing preview keeps the folder, breadcrumb, and filename filter intact
    const closeSection = docsTs.slice(docsTs.indexOf('  closePreview() {'), docsTs.indexOf('  goToBreadcrumb('));
    assert.match(closeSection, /this\.previewItem\.set\(null\)/);
    assert.doesNotMatch(closeSection, /searchTerm\.set\(''\)/);
    assert.doesNotMatch(closeSection, /searchInputValue\.set\(''\)/);
  });
});
