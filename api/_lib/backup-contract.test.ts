import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  FIRESTORE_BACKUP_COLLECTION_CATALOG,
  FIRESTORE_COLLECTION_CATALOG,
  FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG,
  FIRESTORE_ROOT_COLLECTION_CATALOG,
  FIRESTORE_SUBCOLLECTION_CATALOG,
  V2_COLLECTIONS,
  appPath,
  pathBelongsToApp,
  safeBackupName,
} from './backup-contract.js';
import { isRestoreablePath } from './firestore-backup.js';
import { resolveBackupStaffPermissions } from './backup-auth.js';

describe('LIMS backup coverage contract', () => {
  it('keeps the audited Firestore catalog explicit and unique', () => {
    assert.equal(FIRESTORE_COLLECTION_CATALOG.length, 49);
    assert.equal(new Set(FIRESTORE_COLLECTION_CATALOG).size, 49);
    // Backups already on Drive list exactly these collections; the set must never change.
    assert.equal(V2_COLLECTIONS.length, 48);
    assert.deepEqual(FIRESTORE_COLLECTION_CATALOG.filter(name => !(V2_COLLECTIONS as readonly string[]).includes(name)), ['standard_stocktakes']);
    assert.deepEqual(FIRESTORE_COLLECTION_CATALOG.filter(collection => collection.startsWith('duty_')), [
      'duty_schedules',
      'duty_staff', 'duty_ai_profiles', 'duty_swap_requests',
    ]);
    assert.deepEqual(FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG, [
      'daily_checks',
      'public',
      'stats_aggregates',
    ]);
    assert.equal(FIRESTORE_BACKUP_COLLECTION_CATALOG.length, 52);
    assert.equal(new Set(FIRESTORE_BACKUP_COLLECTION_CATALOG).size, 52);
    assert.deepEqual(FIRESTORE_ROOT_COLLECTION_CATALOG, ['releases']);
    assert.deepEqual(FIRESTORE_SUBCOLLECTION_CATALOG, [
      { parentCollection: 'inventory', collection: 'history' },
      { parentCollection: 'reference_standards', collection: 'logs' },
      { parentCollection: 'sops', collection: 'history' },
      { parentCollection: 'requests', collection: 'history' },
      { parentCollection: 'duty_ai_profiles', collection: 'reviews' },
      { parentCollection: 'duty_swap_requests', collection: 'audit' },
      { parentCollection: 'standard_code_recall_runs', collection: 'items' },
      { parentCollection: 'requests', collection: 'publication_jobs' },
    ]);
  });

  it('protects runtime paths and prevents v1 replacement from deleting new schema data', () => {
    for (const path of ['qc_spike_sync/oauth_credentials', 'qc_spike_ledger/a', 'maintenance_runs/a',
      'qc_spike_outbox/b', 'security_rate_limits/a', 'requests/a/publication_jobs/active', 'unknown/b']) {
      for (const version of [1, 2, 3]) assert.equal(isRestoreablePath('artifacts/app/' + path, 'app', version), false);
    }
    for (const path of ['duty_ai_profiles/a/reviews/b', 'duty_swap_requests/a/audit/b',
      'standard_code_recall_runs/a/items/b', 'qc_spike_baselines/b']) {
      assert.equal(isRestoreablePath('artifacts/app/' + path, 'app', 1), false);
      assert.equal(isRestoreablePath('artifacts/app/' + path, 'app', 2), true);
      assert.equal(isRestoreablePath('artifacts/app/' + path, 'app', 3), true);
    }
    // A full restore of an older backup must leave stocktake records alone.
    assert.equal(isRestoreablePath('artifacts/app/standard_stocktakes/a', 'app', 2), false);
    assert.equal(isRestoreablePath('artifacts/app/standard_stocktakes/a', 'app', 3), true);
  });

  it('accepts only document paths in the LIMS namespace or releases', () => {
    assert.equal(appPath('lims-cloud-fixed'), 'artifacts/lims-cloud-fixed');
    assert.equal(pathBelongsToApp('artifacts/lims-cloud-fixed/sops/sop-1', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/sops/sop-1', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/sops/sop-1/history/h-1', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/duty_schedules/2026-09-01', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/duty_staff/staff-1', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('releases/v1', 'lims-cloud-fixed'), true);
    assert.equal(isRestoreablePath('artifacts/other-app/sops/sop-1', 'lims-cloud-fixed'), false);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/auth_sessions/session-1', 'lims-cloud-fixed'), false);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/backup_locks/lock-1', 'lims-cloud-fixed'), false);
    assert.equal(isRestoreablePath('artifacts/lims-cloud-fixed/sops/../users/admin', 'lims-cloud-fixed'), false);
    assert.equal(safeBackupName('LIMS / backup: 2026'), 'LIMS_backup_2026');
  });

  it('treats missing Drive access as a setup state instead of HTTP 503', () => {
    const source = readFileSync(new URL('./backup-http.ts', import.meta.url), 'utf8');
    const listHandler = source.slice(
      source.indexOf('export async function backupListHandler'),
      source.indexOf('export async function backupCreateHandler')
    );
    assert.match(listHandler, /if \(!access\) \{[\s\S]*res\.status\(200\)[\s\S]*accessAvailable:\s*false[\s\S]*setupRequired:\s*true/);
    assert.doesNotMatch(listHandler, /res\.status\(503\)/);
  });

  it('does not revive stale static profile.permissions in backup authorization when staff has an assigned roleId', () => {
    const staleStaff = {
      role: 'staff',
      roleId: 'role_backup_revoked',
      permissions: ['backup_restore', 'backup_create'],
      customPermissions: [] as string[],
    };
    assert.deepEqual(resolveBackupStaffPermissions(staleStaff, []), []);
    assert.deepEqual(resolveBackupStaffPermissions(staleStaff, ['backup_verify']), ['backup_verify']);
    assert.deepEqual(
      resolveBackupStaffPermissions({ ...staleStaff, customPermissions: ['backup_verify'] }, []),
      ['backup_verify']
    );
    // Legacy profile without roleId unions customPermissions and static permissions
    assert.deepEqual(
      resolveBackupStaffPermissions(
        { role: 'staff', permissions: ['backup_create'], customPermissions: ['backup_verify'] },
        []
      ),
      ['backup_verify', 'backup_create']
    );
  });
});
