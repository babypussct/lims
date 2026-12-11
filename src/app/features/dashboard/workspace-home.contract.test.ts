import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import {
  NAVIGATION_GROUPS,
  ROUTE_ACCESS,
  ROUTE_TITLES,
  canAccessNavigationTarget,
  canAccessRouteSegment,
  normalizeVietnameseSearchText
} from '../../core/layout/navigation.config';
import { getPersonallyUsedStandardIds, summarizeStandardExpiryAlerts } from '../../shared/utils/standard-fefo';
import {
  buildWorkspaceActionItems,
  buildWorkspaceContinueItems,
  evaluateStandardExpirySummaryAlert,
  isRequestOwnedByUser,
  resolveWorkspaceShortcutAction
} from './workspace-home.utils';
import {
  WORKSPACE_PREFS_STORAGE_PREFIX,
  buildShortcutCustomizerGroups,
  movePinnedShortcutId,
  parseStoredWorkspacePrefs,
  resolvePinnedShortcuts,
  togglePinnedShortcutId
} from '../../core/services/workspace-preferences.utils';
import type { InventoryItem } from '../../core/models/inventory.model';
import type { Request } from '../../core/models/request.model';
import type { ReferenceStandard, StandardRequest, UsageLog } from '../../core/models/standard.model';

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('My Workspace Home & Overview split contract', () => {
  it('routes /dashboard to WorkspaceHomeComponent and /overview to DashboardComponent', () => {
    const routes = read('../../app.routes.ts');

    assert.match(routes, /path:\s*'dashboard'[\s\S]*?workspace-home\.component[\s\S]*?WorkspaceHomeComponent/);
    assert.match(routes, /path:\s*'overview'[\s\S]*?dashboard\.component[\s\S]*?DashboardComponent/);
    assert.equal(ROUTE_TITLES['dashboard'], 'Trang Chủ');
    assert.equal(ROUTE_TITLES['overview'], 'Tổng Quan');
  });

  it('keeps WorkspaceHomeComponent lightweight and wires cold-start hydration, audit support, and loading states', () => {
    const component = read('./workspace-home.component.ts');
    const template = read('./workspace-home.component.html');
    const search = read('../../core/services/unified-search.service.ts');
    const cache = read('../standards/services/standard-cache.service.ts');
    const inventoryTs = read('../inventory/inventory.component.ts');
    const inventoryHtml = read('../inventory/inventory.component.html');

    assert.doesNotMatch(component, /chart\.js/i);
    assert.doesNotMatch(component, /StatsService/);
    assert.doesNotMatch(component, /ActivityFeedService/);
    assert.doesNotMatch(component, /DailyChecklistComponent/);
    assert.doesNotMatch(component, /DutyDashboardComponent/);

    // Home must NOT eagerly open the broad approvedRequests realtime listener; uses bounded TTL projection + controlled refresh instead
    assert.doesNotMatch(component, /ensureApprovedRequestsListener\(/);
    assert.match(component, /this\.state\.loadWorkspaceContinueBatches\(/);
    assert.match(component, /this\.stdService\.getExpiryAlertSummary\(30/);
    assert.match(component, /implements OnDestroy/);
    assert.match(component, /document\.addEventListener\('visibilitychange', this\.handleControlledRefresh\)/);
    assert.match(component, /window\.addEventListener\('focus', this\.handleControlledRefresh\)/);
    assert.match(component, /document\.removeEventListener\('visibilitychange', this\.handleControlledRefresh\)/);
    assert.doesNotMatch(component, /setInterval\s*\(/);
    for (const event of ['pointerdown', 'keydown', 'wheel']) {
      assert.ok(component.includes(`document.addEventListener('${event}', this.handleControlledRefresh`));
      assert.ok(component.includes(`document.removeEventListener('${event}', this.handleControlledRefresh, true)`));
    }
    assert.match(component, /userEmail: user\?\.email/);
    assert.match(cache, /canViewStandards\(\) && !this\.auth\.canViewStandardAudit\(\)/);
    assert.match(cache, /where\('expiry_date', '>', ''\)/);
    assert.match(cache, /where\('expiry_date', '<=', cutoffKey\)/);
    const alertQuery = cache.slice(cache.indexOf('async getExpiryAlertSummary('), cache.indexOf('private toLocalDateKey('));
    assert.match(alertQuery, /where\('status', 'in', \['AVAILABLE', 'IN_USE', 'ACTIVE'\]\)/);
    assert.match(alertQuery, /where\('expiry_date', '>', ''\)/);
    assert.match(alertQuery, /expiryAlertSummaryCache/);
    assert.match(alertQuery, /expiryAlertInFlight/);
    assert.match(cache, /EXPIRY_ALERT_MAX_PAGES = 3/);
    assert.match(alertQuery, /page < this\.EXPIRY_ALERT_MAX_PAGES/);
    assert.match(alertQuery, /startAfter\(cursor\)/);
    assert.match(alertQuery, /cursor = snap\.docs\[snap\.docs\.length - 1\]/);
    assert.match(alertQuery, /snap\.metadata\.fromCache \|\| snap\.size >= this\.EXPIRY_ALERT_LIMIT/);
    assert.match(alertQuery, /summarizeStandardExpiryAlerts\(cached, windowDays, now, true\)/);

    // UnifiedSearch stays live via StandardCacheService.cacheVersion & bounded on-demand search (never full catalogue scan)
    assert.doesNotMatch(search, /getCompleteCatalogue\(/);
    assert.doesNotMatch(search, /fetchAllAndCache\(/);
    assert.match(search, /this\.stdService\.cacheVersion\(\)/);
    assert.match(search, /this\.stdService\.getCompleteCatalogueFromMemory\(\)/);
    assert.match(search, /this\.stdService\.searchOperationalStandards\(/);
    assert.match(search, /shouldAutoQueryStandards\(/);
    assert.match(search, /standardsSearchState/);
    assert.match(search, /if \(scopeKey !== this\.activeScopeKey\)[\s\S]*?untracked\(\(\) => \{[\s\S]*?this\.paletteOpen\(\)[\s\S]*?this\.scheduleStandardsSearch\(/);

    // Loading state separation in WorkspaceHome template
    assert.match(template, /actionsLoading\(\)/);
    assert.match(template, /continueLoading\(\)/);
    assert.match(template, /<app-skeleton\b/);

    // Consistent threshold ?? 5 across inventory
    assert.match(inventoryTs, /threshold \?\? 5/);
    assert.match(inventoryHtml, /threshold \?\? 5/);

    assert.match(template, /<app-page-header\b/);
    assert.match(template, /aria-label="Việc cần xử lý"/);
    assert.match(template, /aria-label="Tiếp tục công việc"/);
    assert.match(template, /aria-label="Lối tắt"/);
    assert.match(template, /title="Tùy chỉnh lối tắt"/);
    assert.doesNotMatch(template, /aria-label="Tìm kiếm thống nhất"/);
    assert.doesNotMatch(template, /aria-label="Bắt đầu nhanh"/);
    assert.doesNotMatch(template, /aria-label="Ghim của tôi"/);
    assert.doesNotMatch(template, /aria-label="Tất cả chức năng"/);
    assert.doesNotMatch(template, /openOverview\(\)/);
    assert.equal((template.match(/qrService\.startScan\(\)/g) || []).length, 1);
    assert.match(template, /bg-indigo-600/);

    // Work-first ordering: Action & Continue panels come before Shortcuts
    assert.ok(template.indexOf('aria-label="Việc cần xử lý"') < template.indexOf('aria-label="Lối tắt"'));
    assert.ok(template.indexOf('aria-label="Tiếp tục công việc"') < template.indexOf('aria-label="Lối tắt"'));

    // Mobile drawer keeps one primary QR CTA and removes duplicate QR tile in system group
    const bottomNav = read('../../core/layout/bottom-nav.component.ts');
    assert.match(bottomNav, /Quét Mã/);
    assert.doesNotMatch(bottomNav, /id:\s*'scan'[\s\S]*?name:\s*'Quét QR'/);
  });

  it('unifies navigation access evaluation including results-view and Standard Audit Mode restrictions', () => {
    assert.equal(ROUTE_ACCESS['results-view'], PERMISSIONS.SOP_VIEW);
    assert.equal(ROUTE_ACCESS['target-groups'], PERMISSIONS.MASTER_DATA_MANAGE);
    assert.equal(ROUTE_ACCESS['master-targets'], PERMISSIONS.MASTER_DATA_MANAGE);
    assert.equal(ROUTE_ACCESS['matrix-types'], PERMISSIONS.MASTER_DATA_MANAGE);
    assert.equal(ROUTE_ACCESS['master-devices'], PERMISSIONS.MASTER_DATA_MANAGE);
    assert.equal(ROUTE_ACCESS['sample-description-master'], PERMISSIONS.MASTER_DATA_MANAGE);

    const noSopContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (perm: string) => perm === PERMISSIONS.INVENTORY_VIEW
    };
    assert.equal(canAccessRouteSegment('/results-view/batch-1', noSopContext), false);

    const auditContext = {
      isAdmin: false,
      isStandardAuditMode: true,
      hasPermission: (perm: string) => perm === PERMISSIONS.STANDARD_AUDIT_VIEW || perm === PERMISSIONS.STANDARD_REQUEST
    };

    assert.equal(canAccessRouteSegment('/standards', auditContext), true);
    assert.equal(canAccessRouteSegment('/standard-requests', auditContext), false);
    assert.equal(canAccessRouteSegment('/standard-usage', auditContext), false);

    const adminContext = {
      isAdmin: true,
      isStandardAuditMode: true,
      hasPermission: () => false
    };
    assert.equal(canAccessNavigationTarget(PERMISSIONS.BATCH_RUN, true, adminContext), true);

    const overviewGroup = NAVIGATION_GROUPS.find(g => g.id === 'overview');
    assert.ok(overviewGroup?.items.some(item => item.id === 'dashboard'));
    assert.ok(overviewGroup?.items.some(item => item.id === 'overview'));
  });

  it('normalizes Vietnamese diacritics and đ/Đ for unified search', () => {
    assert.equal(normalizeVietnameseSearchText('Lập Mẻ Phân Tích'), 'lap me phan tich');
    assert.equal(normalizeVietnameseSearchText('Chất Chuẩn Đối Chiếu'), 'chat chuan doi chieu');
    assert.equal(normalizeVietnameseSearchText('  Định mức  '), 'dinh muc');
  });

  it('uses UID-scoped storage for workspace preferences and supports QR one-shot capture', () => {
    const prefs = read('../../core/services/workspace-preferences.service.ts');
    const prefsUtils = read('../../core/services/workspace-preferences.utils.ts');
    const qr = read('../../core/services/qr-global.service.ts');

    assert.equal(WORKSPACE_PREFS_STORAGE_PREFIX, 'lims_workspace_prefs_v1:');
    assert.match(prefsUtils, /lims_workspace_prefs_v1:/);
    assert.match(prefs, /WORKSPACE_PREFS_STORAGE_PREFIX/);
    assert.match(prefs, /NavigationEnd/);
    assert.match(prefs, /this\.activeUid = uid/);
    assert.match(qr, /startScanForCapture\(/);
    assert.match(qr, /this\.activeCaptureSession = null/);
  });

  it('preserves legacy custom pins (including empty []), prioritizes traceability for Audit Mode, and enforces shortcut permissions', () => {
    const fullTechContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (perm: string) =>
        [
          PERMISSIONS.BATCH_RUN,
          PERMISSIONS.SOP_VIEW,
          PERMISSIONS.STANDARD_VIEW,
          PERMISSIONS.STANDARD_REQUEST,
          PERMISSIONS.INVENTORY_VIEW,
          PERMISSIONS.RESULT_VIEW
        ].includes(perm as any)
    };

    // 1. Default shortcuts for technician: 6 operational items in Work-first order
    const defaultTech = resolvePinnedShortcuts(null, fullTechContext);
    assert.deepEqual(
      defaultTech.map(i => i.id),
      ['smart-batch', 'prep', 'standards', 'results', 'inventory', 'documents']
    );

    // 2. Legacy custom pins preserve exact order and filter out revoked/unknown IDs
    const parsedLegacy = parseStoredWorkspacePrefs(JSON.stringify({
      recent: [],
      pinnedIds: ['documents', 'traceability', 'editor', 'standards', 'unknown-id']
    }));
    assert.deepEqual(parsedLegacy.pinnedIds, ['documents', 'traceability', 'editor', 'standards', 'unknown-id']);
    const resolvedLegacy = resolvePinnedShortcuts(parsedLegacy.pinnedIds, fullTechContext);
    assert.deepEqual(resolvedLegacy.map(i => i.id), ['documents', 'traceability', 'standards']);

    // 3. Explicit empty custom pins [] is preserved (does NOT reset to defaults)
    const parsedEmpty = parseStoredWorkspacePrefs(JSON.stringify({ recent: [], pinnedIds: [] }));
    assert.deepEqual(parsedEmpty.pinnedIds, []);
    assert.deepEqual(resolvePinnedShortcuts(parsedEmpty.pinnedIds, fullTechContext), []);

    // 4. Standard Audit Mode defaults prioritize standards + traceability and hide operational standard-requests
    const auditContext = {
      isAdmin: false,
      isStandardAuditMode: true,
      hasPermission: (perm: string) =>
        perm === PERMISSIONS.STANDARD_AUDIT_VIEW || perm === PERMISSIONS.STANDARD_REQUEST
    };
    const auditDefaults = resolvePinnedShortcuts(null, auditContext);
    assert.equal(auditDefaults[0]?.id, 'standards');
    assert.equal(auditDefaults[1]?.id, 'traceability');
    assert.equal(auditDefaults.some(i => i.id === 'standard-requests' || i.id === 'standard-usage'), false);

    // 5. Traceability is available in customizer groups while remaining hidden from Sidebar
    const overviewGroup = NAVIGATION_GROUPS.find(g => g.id === 'overview');
    const traceNav = overviewGroup?.items.find(i => i.id === 'traceability');
    assert.equal(traceNav?.menuHidden, true);
    assert.equal(traceNav?.shortcutEligible, true);

    const customizerGroups = buildShortcutCustomizerGroups(auditContext, false);
    assert.equal(
      customizerGroups.some(g => g.items.some(i => i.id === 'traceability')),
      true
    );
    assert.equal(
      customizerGroups.some(g => g.items.some(i => i.id === 'standard-requests')),
      false
    );
    assert.equal(
      buildShortcutCustomizerGroups(auditContext, true).some(g =>
        g.items.some(i => i.id === 'standard-requests' || i.id === 'standard-usage')
      ),
      false
    );

    // 6. Customizer add/remove/reorder enforces permissions and max limit of 6
    const accessibleIds = new Set(['smart-batch', 'prep', 'standards', 'results', 'inventory', 'documents', 'traceability']);
    const forbiddenAdd = togglePinnedShortcutId(['smart-batch'], ['smart-batch'], 'editor', accessibleIds);
    assert.equal(forbiddenAdd.changed, false);
    assert.equal(forbiddenAdd.reason, 'forbidden');

    const fullSix = ['smart-batch', 'prep', 'standards', 'results', 'inventory', 'documents'];
    const limitAdd = togglePinnedShortcutId(fullSix, fullSix, 'traceability', accessibleIds);
    assert.equal(limitAdd.changed, false);
    assert.equal(limitAdd.reason, 'limit');

    const removedToEmpty = togglePinnedShortcutId(['smart-batch'], ['smart-batch'], 'smart-batch', accessibleIds);
    assert.equal(removedToEmpty.changed, true);
    assert.deepEqual(removedToEmpty.nextIds, []);

    const moved = movePinnedShortcutId(['smart-batch', 'prep', 'standards'], ['smart-batch', 'prep', 'standards'], 'standards', -1);
    assert.equal(moved.changed, true);
    assert.deepEqual(moved.nextIds, ['smart-batch', 'standards', 'prep']);

    // 7. Hidden-pin preservation across temporary permission loss & Standard Audit Mode
    const noInventoryContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (perm: string) =>
        [
          PERMISSIONS.BATCH_RUN,
          PERMISSIONS.SOP_VIEW,
          PERMISSIONS.STANDARD_VIEW,
          PERMISSIONS.STANDARD_REQUEST
        ].includes(perm as any)
    };
    const noInventoryAccessible = new Set(['smart-batch', 'prep', 'standards', 'results', 'documents', 'traceability', 'standard-requests', 'overview', 'duty-stats']);
    const originalPins = ['smart-batch', 'inventory', 'prep', 'results', 'standards', 'documents'];

    // While inventory permission is revoked, user sees 5 visible items
    const visibleWithoutInv = resolvePinnedShortcuts(originalPins, noInventoryContext).map(i => i.id);
    assert.deepEqual(visibleWithoutInv, ['smart-batch', 'prep', 'results', 'standards', 'documents']);

    // Reordering visible items keeps hidden 'inventory' untouched in storage
    const afterReorder = movePinnedShortcutId(originalPins, visibleWithoutInv, 'prep', -1);
    assert.equal(afterReorder.changed, true);
    assert.deepEqual(afterReorder.nextIds, ['prep', 'inventory', 'smart-batch', 'results', 'standards', 'documents']);

    // Adding a 6th visible item while 'inventory' is hidden keeps 'inventory' in storage (7 stored, 6 visible)
    const visibleAfterReorder = resolvePinnedShortcuts(afterReorder.nextIds, noInventoryContext).map(i => i.id);
    const afterAddTrace = togglePinnedShortcutId(afterReorder.nextIds, visibleAfterReorder, 'traceability', noInventoryAccessible);
    assert.equal(afterAddTrace.changed, true);
    assert.deepEqual(afterAddTrace.nextIds, ['prep', 'inventory', 'smart-batch', 'results', 'standards', 'documents', 'traceability']);

    // Persisting and reloading keeps all 7 stored IDs (6 visible + 1 hidden)
    const roundTripped = parseStoredWorkspacePrefs(JSON.stringify({ recent: [], pinnedIds: afterAddTrace.nextIds }));
    assert.deepEqual(roundTripped.pinnedIds, afterAddTrace.nextIds);
    assert.equal(resolvePinnedShortcuts(roundTripped.pinnedIds, noInventoryContext).length, 6);

    // Once inventory permission is restored, 'inventory' reappears automatically in its preserved slot
    const restoredVisible = resolvePinnedShortcuts(roundTripped.pinnedIds, fullTechContext).map(i => i.id);
    assert.deepEqual(restoredVisible, ['prep', 'inventory', 'smart-batch', 'results', 'standards', 'documents']);

    // Unpinning all visible items while a hidden pin exists shows 0 visible items (no reset to defaults) and preserves hidden pin
    const onlyHidden = togglePinnedShortcutId(['inventory', 'prep'], ['prep'], 'prep', noInventoryAccessible);
    assert.equal(onlyHidden.changed, true);
    assert.deepEqual(onlyHidden.nextIds, ['inventory']);
    assert.deepEqual(resolvePinnedShortcuts(onlyHidden.nextIds, noInventoryContext), []);
    assert.deepEqual(resolvePinnedShortcuts(onlyHidden.nextIds, fullTechContext).map(i => i.id), ['inventory']);

    // Standard Audit Mode reordering preserves operational 'standard-requests' pin
    const auditMixedPins = ['standards', 'standard-requests', 'traceability'];
    const auditVisible = resolvePinnedShortcuts(auditMixedPins, auditContext).map(i => i.id);
    assert.deepEqual(auditVisible, ['standards', 'traceability']);
    const auditReordered = movePinnedShortcutId(auditMixedPins, auditVisible, 'traceability', -1);
    assert.deepEqual(auditReordered.nextIds, ['traceability', 'standard-requests', 'standards']);
    assert.deepEqual(resolvePinnedShortcuts(auditReordered.nextIds, fullTechContext).map(i => i.id), ['traceability', 'standard-requests', 'standards']);

    // 8. Selective Launcher vs Direct Route behavior + access check
    const allItems = NAVIGATION_GROUPS.flatMap(g => g.items);
    const byId = (id: string) => allItems.find(i => i.id === id)!;

    assert.deepEqual(resolveWorkspaceShortcutAction(byId('smart-batch'), fullTechContext), { allowed: true, kind: 'launcher', launcherKind: 'smart-batch' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('prep'), fullTechContext), { allowed: true, kind: 'launcher', launcherKind: 'prep' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('standards'), fullTechContext), { allowed: true, kind: 'launcher', launcherKind: 'standards' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('traceability'), fullTechContext), { allowed: true, kind: 'launcher', launcherKind: 'traceability' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('results'), fullTechContext), { allowed: true, kind: 'route', path: '/results' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('inventory'), fullTechContext), { allowed: true, kind: 'route', path: '/inventory' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('documents'), fullTechContext), { allowed: true, kind: 'route', path: '/documents' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('standard-requests'), fullTechContext), { allowed: true, kind: 'route', path: '/standard-requests' });

    // Denied when lacking permission or in Standard Audit Mode
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('editor'), fullTechContext), { allowed: false, kind: 'denied' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('standard-requests'), auditContext), { allowed: false, kind: 'denied' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('standards'), auditContext), { allowed: true, kind: 'launcher', launcherKind: 'standards' });
    assert.deepEqual(resolveWorkspaceShortcutAction(byId('traceability'), auditContext), { allowed: true, kind: 'launcher', launcherKind: 'traceability' });
  });
});

describe('WorkspaceHome behavioral rules', () => {
  const dec8 = new Date(2026, 11, 8, 10, 0, 0); // 2026-12-08 local
  const nowMs = dec8.getTime();

  it('prioritizes expired lots (including IN_USE/reserved) over soon-to-expire lots and excludes depleted/released/deleted', () => {
    const standards = [
      { id: 'soon-1', name: 'Lot Dec 20', status: 'AVAILABLE', expiry_date: '2026-12-20' },
      { id: 'exp-1', name: 'Lot Dec 07 (Expired)', status: 'IN_USE', expiry_date: '2026-12-07' },
      { id: 'safe-1', name: 'Lot Mar 2027', status: 'AVAILABLE', expiry_date: '2027-03-15' },
      { id: 'dep-1', name: 'Depleted Expired', status: 'DEPLETED', expiry_date: '2026-11-01' },
      { id: 'rel-1', name: 'Released Expired', status: 'AVAILABLE', lifecycle_status: 'RELEASED', expiry_date: '2026-11-01' },
      { id: 'del-1', name: 'Deleted Expired', status: 'AVAILABLE', _isDeleted: true, expiry_date: '2026-11-01' }
    ] as ReferenceStandard[];

    const summary = summarizeStandardExpiryAlerts(standards, 30, dec8);
    assert.equal(summary.expiredCount, 1);
    assert.equal(summary.expiringSoonCount, 1);
    assert.equal(summary.totalCount, 2);
    assert.equal(summary.mostUrgent?.id, 'exp-1');

    const alert = evaluateStandardExpirySummaryAlert(summary, dec8);
    assert.equal(alert?.tone, 'rose');
    assert.equal(alert?.countLabel, '2');
    assert.equal(alert?.path, '/standards');
    assert.match(alert?.subtitle || '', /1 đã hết hạn · 1 sắp hết hạn/);
    assert.match(alert?.subtitle || '', /Lot Dec 07 \(Expired\)/);
  });

  it('matches request ownership by createdByUid first and falls back to displayName only for legacy records', () => {
    assert.equal(isRequestOwnedByUser({ createdByUid: 'u1', user: 'Other' }, 'u1', 'An'), true);
    assert.equal(isRequestOwnedByUser({ createdByUid: 'u2', user: 'An' }, 'u1', 'An'), false);
    assert.equal(isRequestOwnedByUser({ user: 'An' }, 'u1', 'An'), true);
    assert.equal(isRequestOwnedByUser({ user: 'Binh' }, 'u1', 'An'), false);
  });

  it('shows an incomplete-data warning even when the bounded scan or offline cache finds zero eligible lots', () => {
    const historical = Array.from({ length: 75 }, (_, i) => ({
      id: `historical-${i}`, name: 'Closed lot', status: 'AVAILABLE', lifecycle_status: 'CLOSED', expiry_date: '2025-01-01'
    })) as ReferenceStandard[];
    const incomplete = summarizeStandardExpiryAlerts(historical, 30, dec8, true);
    assert.equal(incomplete.totalCount, 0);
    const alert = evaluateStandardExpirySummaryAlert(incomplete, dec8);
    assert.equal(alert?.countLabel, '?');
    assert.equal(alert?.path, '/standards');
    assert.match(alert?.title || '', /Chưa thể kiểm tra đầy đủ/);
    assert.equal(evaluateStandardExpirySummaryAlert(summarizeStandardExpiryAlerts([], 30, dec8), dec8), null);
  });

  it('retains an eligible lot after historical rows and indicates a partial count with a catalogue link', () => {
    const historical = Array.from({ length: 25 }, (_, i) => ({
      id: `historical-${i}`, name: 'Released lot', status: 'AVAILABLE', lifecycle_status: 'RELEASED', expiry_date: '2025-01-01'
    })) as ReferenceStandard[];
    const eligible = { id: 'eligible', name: 'Eligible lot', status: 'IN_USE', expiry_date: '2026-12-07' } as ReferenceStandard;
    const summary = summarizeStandardExpiryAlerts([...historical, eligible], 30, dec8, true);
    assert.equal(summary.totalCount, 1);
    assert.equal(summary.mostUrgent?.id, 'eligible');
    const alert = evaluateStandardExpirySummaryAlert(summary, dec8);
    assert.equal(alert?.countLabel, '1+');
    assert.match(alert?.subtitle || '', /dữ liệu chưa đầy đủ/);
    assert.equal(alert?.path, '/standards');
  });

  it('includes both PENDING_APPROVAL and PENDING_RETURN in technician waiting items and respects threshold 0', () => {
    const techContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (perm: string) =>
        [
          PERMISSIONS.SOP_VIEW,
          PERMISSIONS.STANDARD_REQUEST,
          PERMISSIONS.STANDARD_VIEW,
          PERMISSIONS.INVENTORY_VIEW
        ].includes(perm as any)
    };

    const requests = [
      { id: 'r1', sopId: 's1', sopName: 'SOP A', items: [], status: 'pending', timestamp: nowMs, createdByUid: 'u1', user: 'An' },
      { id: 'r2', sopId: 's2', sopName: 'SOP B', items: [], status: 'pending', timestamp: nowMs, createdByUid: 'u2', user: 'Binh' }
    ] as Request[];

    const standardRequests = [
      { id: 'sr1', standardId: 'st1', standardName: 'Std 1', requestedBy: 'u1', requestedByName: 'An', requestDate: nowMs, purpose: 'Test', status: 'PENDING_APPROVAL' },
      { id: 'sr2', standardId: 'st2', standardName: 'Std 2', requestedBy: 'u1', requestedByName: 'An', requestDate: nowMs, purpose: 'Return', status: 'PENDING_RETURN' },
      { id: 'sr3', standardId: 'st3', standardName: 'Std 3', requestedBy: 'u2', requestedByName: 'Binh', requestDate: nowMs, purpose: 'Other', status: 'PENDING_APPROVAL' }
    ] as StandardRequest[];

    const inventory = [
      { id: 'i1', name: 'Zero Threshold OK', stock: 2, threshold: 0, unit: 'mL' },
      { id: 'i2', name: 'Zero Threshold Empty', stock: 0, threshold: 0, unit: 'mL' },
      { id: 'i3', name: 'Default Threshold Low', stock: 5, unit: 'mL' }
    ] as InventoryItem[];

    const summary = summarizeStandardExpiryAlerts(
      [{ id: 'std-soon', name: 'Atrazine', status: 'AVAILABLE', expiry_date: '2026-12-20' } as ReferenceStandard],
      30,
      dec8
    );

    const actions = buildWorkspaceActionItems({
      uid: 'u1',
      displayName: 'An',
      canApproveSop: false,
      canApproveStandards: false,
      accessContext: techContext,
      requests,
      standardRequests,
      inventory,
      expiryAlertSummary: summary,
      now: dec8
    });

    const waitingSop = actions.find(a => a.id === 'waiting-sop');
    assert.equal(waitingSop?.countLabel, '1');
    assert.equal(waitingSop?.kind, 'waiting');

    const waitingStd = actions.find(a => a.id === 'waiting-std');
    assert.equal(waitingStd?.countLabel, '2');
    assert.match(waitingStd?.subtitle || '', /1 chờ duyệt mượn · 1 chờ xác nhận trả/);

    const lowStock = actions.find(a => a.id === 'low-stock');
    assert.equal(lowStock?.countLabel, '2');

    const stdAlert = actions.find(a => a.id === 'expiring-standards');
    assert.equal(stdAlert?.path, '/standards/std-soon');
    assert.equal(stdAlert?.tone, 'amber');
    assert.equal(stdAlert?.title, 'Chất chuẩn bạn từng sử dụng sắp hết hạn trong 30 ngày');
  });

  it('scopes personal expiry history to previously issued lots and the stable employee UID', () => {
    const requests = [
      { standardId: 'used', requestedBy: 'u1', status: 'COMPLETED' },
      { standardId: 'used', requestedBy: 'u1', status: 'IN_PROGRESS' },
      { standardId: 'borrowed', requestedBy: 'u1', status: 'PENDING_RETURN' },
      { standardId: 'pending', requestedBy: 'u1', status: 'PENDING_APPROVAL' },
      { standardId: 'rejected', requestedBy: 'u1', status: 'REJECTED' },
      { standardId: 'other', requestedBy: 'u2', status: 'COMPLETED' },
      { standardId: 'deleted', requestedBy: 'u1', status: 'COMPLETED', _isDeleted: true },
      { standardId: 'rolled-back', requestedBy: 'u1', status: 'COMPLETED', rolledBackAt: 1 }
    ] as StandardRequest[];
    const logs = [
      { standardId: 'direct', userId: 'u1' },
      { standardId: 'other-log', userId: 'u2' },
      { standardId: 'legacy-name-only', user: 'An' },
      { standardId: 'deleted-log', userId: 'u1', _isDeleted: true }
    ] as UsageLog[];
    assert.deepEqual(getPersonallyUsedStandardIds('u1', requests, logs), ['used', 'borrowed', 'direct']);
    const facade = read('../standards/standard.service.ts');
    const cache = read('../standards/services/standard-cache.service.ts');
    assert.match(facade, /this\.auth\.canAssignStandards\(\)\s*\? this\.cache\.getExpiryAlertSummary\(windowDays, now\)\s*:\s*this\.cache\.getPersonalExpiryAlertSummary/);
    assert.match(cache, /where\('requestedBy', '==', uid\)/);
    assert.match(cache, /where\(documentId\(\), 'in', ids\.slice\(offset, offset \+ 30\)\)/);
  });

  it('does not display a generic incomplete-catalogue alert to a technician', () => {
    const input = {
      uid: 'u1', displayName: 'An', canApproveSop: false, canApproveStandards: false,
      accessContext: { isAdmin: false, isStandardAuditMode: false, hasPermission: (p: string) => p === PERMISSIONS.STANDARD_VIEW },
      requests: [], standardRequests: [], inventory: [],
      expiryAlertSummary: summarizeStandardExpiryAlerts([], 30, dec8, true), now: dec8
    };
    assert.equal(buildWorkspaceActionItems(input).some(a => a.id === 'expiring-standards'), false);
    assert.equal(buildWorkspaceActionItems({ ...input, canApproveStandards: true }).some(a => a.id === 'expiring-standards'), true);
  });

  it('hides operational standard-request actions in Standard Audit Mode while keeping standard expiry alerts', () => {
    const auditContext = {
      isAdmin: false,
      isStandardAuditMode: true,
      hasPermission: (perm: string) =>
        perm === PERMISSIONS.STANDARD_AUDIT_VIEW || perm === PERMISSIONS.STANDARD_APPROVE
    };

    const summary = summarizeStandardExpiryAlerts(
      [{ id: 'std-1', name: 'Expired Std', status: 'AVAILABLE', expiry_date: '2026-12-01' } as ReferenceStandard],
      30,
      dec8
    );

    const actions = buildWorkspaceActionItems({
      uid: 'audit-1',
      displayName: 'Auditor',
      canApproveSop: false,
      canApproveStandards: true,
      accessContext: auditContext,
      requests: [],
      standardRequests: [
        { id: 'sr1', standardId: 'st1', standardName: 'Std 1', requestedBy: 'u2', requestedByName: 'Binh', requestDate: nowMs, purpose: 'Test', status: 'PENDING_APPROVAL' }
      ] as StandardRequest[],
      inventory: [],
      expiryAlertSummary: summary,
      now: dec8
    });

    assert.equal(actions.some(a => a.id === 'approve-std' || a.id === 'waiting-std'), false);
    const stdAlert = actions.find(a => a.id === 'expiring-standards');
    assert.equal(stdAlert?.tone, 'rose');
    assert.equal(stdAlert?.countLabel, '1');
  });

  it('builds Continue Working sorted by recency, excludes completed batches, and highlights local drafts', () => {
    const techContext = {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (perm: string) => perm === PERMISSIONS.SOP_VIEW
    };

    const approvedRequests = [
      { id: 'b-old', sopId: 's1', sopName: 'Older Batch', items: [], status: 'approved', timestamp: nowMs - 5000, createdByUid: 'u1' },
      { id: 'b-done', sopId: 's2', sopName: 'Done Batch', items: [], status: 'approved', timestamp: nowMs - 1000, createdByUid: 'u1', analysisResultSummary: { status: 'completed' } },
      { id: 'b-done-status', sopId: 's2', sopName: 'Done Status Batch', items: [], status: 'completed', timestamp: nowMs - 800, createdByUid: 'u1' },
      { id: 'b-draft', sopId: 's3', sopName: 'Local Draft Batch', items: [], status: 'approved', timestamp: nowMs - 2000, createdByUid: 'u2' },
      { id: 'b-locked', sopId: 's4', sopName: 'Locked By Me', items: [], status: 'approved', timestamp: nowMs - 500, createdByUid: 'u2', lockedBy: 'u1' },
      { id: 'b-locked-email', sopId: 's4', sopName: 'Locked By Email', items: [], status: 'approved', timestamp: nowMs - 400, createdByUid: 'u2', lockedBy: 'AN@LAB.TEST' },
      { id: 'b-other', sopId: 's5', sopName: 'Someone Else', items: [], status: 'approved', timestamp: nowMs, createdByUid: 'u2' }
    ] as Request[];

    const items = buildWorkspaceContinueItems({
      uid: 'u1',
      displayName: 'An',
      userEmail: 'an@lab.test',
      accessContext: techContext,
      approvedRequests,
      localDraftIds: new Set(['b-draft'])
    });

    assert.deepEqual(items.map(i => i.id), ['b-locked-email', 'b-locked', 'b-draft', 'b-old']);
    assert.equal(items[0].statusLabel, 'Bạn đang giữ khóa');
    assert.equal(items[1].statusLabel, 'Bạn đang giữ khóa');
    assert.equal(items[2].statusLabel, 'Có bản nháp trên máy');
    assert.equal(items[3].statusLabel, 'Chờ nhập kết quả');
    assert.deepEqual(items[1].primaryPath, ['/results', 'b-locked']);
    assert.equal(items[1].secondaryLinks.some(l => l.label === 'Xem mẻ'), true);
  });
});
