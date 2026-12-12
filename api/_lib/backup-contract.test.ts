import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  FIRESTORE_BACKUP_COLLECTION_CATALOG,
  FIRESTORE_COLLECTION_CATALOG,
  FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG,
  FIRESTORE_ROOT_COLLECTION_CATALOG,
  FIRESTORE_SUBCOLLECTION_CATALOG,
  appPath,
  pathBelongsToApp,
  safeBackupName,
} from './backup-contract.js';
import { isRestoreablePath } from './firestore-backup.js';
import { resolveBackupStaffPermissions } from './backup-auth.js';

describe('LIMS backup coverage contract', () => {
  it('keeps the audited Firestore catalog explicit and unique', () => {
    assert.equal(FIRESTORE_COLLECTION_CATALOG.length, 34);
    assert.equal(new Set(FIRESTORE_COLLECTION_CATALOG).size, 34);
    assert.deepEqual(FIRESTORE_COLLECTION_CATALOG.filter(collection => collection.startsWith('duty_')), [
      'duty_schedules',
      'duty_staff',
    ]);
    assert.deepEqual(FIRESTORE_RETAINED_LEGACY_COLLECTION_CATALOG, [
      'daily_checks',
      'public',
      'stats_aggregates',
    ]);
    assert.equal(FIRESTORE_BACKUP_COLLECTION_CATALOG.length, 37);
    assert.equal(new Set(FIRESTORE_BACKUP_COLLECTION_CATALOG).size, 37);
    assert.deepEqual(FIRESTORE_ROOT_COLLECTION_CATALOG, ['releases']);
    assert.deepEqual(FIRESTORE_SUBCOLLECTION_CATALOG, [
      { parentCollection: 'inventory', collection: 'history' },
      { parentCollection: 'reference_standards', collection: 'logs' },
      { parentCollection: 'sops', collection: 'history' },
      { parentCollection: 'requests', collection: 'history' },
    ]);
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
