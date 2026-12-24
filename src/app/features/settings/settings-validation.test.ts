import { readFileSync } from 'node:fs';
import { configRevisions, changedConfigGroups } from '../../core/services/config-revisions';
import { RecyclePreview, referencesInventory, canProceedWithRecycle } from '../config/recycle-preview';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, setDoc, terminate } from 'firebase/firestore';

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  findUsersReferencingRole,
  validateCategoriesDraft,
  validateSafetyConfigDraft,
} from './settings-validation.utils';

describe('Settings validation hardening', () => {
  it('normalizes category values without silently dropping incomplete rows', () => {
    assert.deepEqual(validateCategoriesDraft([
      { id: ' reagent ', name: ' Hóa chất ' },
      { id: 'solvent', name: 'Dung môi' },
    ]), {
      ok: true,
      value: [
        { id: 'reagent', name: 'Hóa chất' },
        { id: 'solvent', name: 'Dung môi' },
      ],
    });

    const incomplete = validateCategoriesDraft([
      { id: 'reagent', name: 'Hóa chất' },
      { id: '', name: 'Dòng đang nhập dở' },
    ]);
    assert.equal(incomplete.ok, false);
    if (!incomplete.ok) assert.match(incomplete.message, /dòng 2/i);
  });

  it('rejects duplicate category ids case-insensitively', () => {
    const result = validateCategoriesDraft([
      { id: 'Standard', name: 'Chất chuẩn' },
      { id: 'standard', name: 'Chuẩn khác' },
    ]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /trùng/i);
  });

  it('requires all safety margins to stay within 0-100 percent', () => {
    const valid = validateSafetyConfigDraft(10, [
      { category: 'standard', margin: 2.5 },
      { category: 'solvent', margin: 20 },
    ]);
    assert.deepEqual(valid, {
      ok: true,
      value: {
        defaultMargin: 10,
        rules: { standard: 2.5, solvent: 20 },
      },
    });

    for (const badValue of ['', null, undefined, -0.1, 100.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(validateSafetyConfigDraft(badValue, []).ok, false);
    }

    assert.equal(validateSafetyConfigDraft(10, [{ category: 'standard', margin: 101 }]).ok, false);
  });

  it('rejects blank and duplicate safety rule categories', () => {
    assert.equal(validateSafetyConfigDraft(10, [{ category: '', margin: 10 }]).ok, false);
    assert.equal(validateSafetyConfigDraft(10, [
      { category: 'Solvent', margin: 10 },
      { category: 'solvent', margin: 15 },
    ]).ok, false);
  });

  it('finds every user still referencing a role before deletion', () => {
    const users = [
      { uid: 'u1', role: 'staff', roleId: 'role_qc' },
      { uid: 'u2', role: 'staff', roleId: 'role_other' },
      { uid: 'u3', role: 'staff', roleId: 'role_qc' },
      { uid: 'u4', role: 'manager', roleId: 'role_qc' },
    ];
    assert.deepEqual(findUsersReferencingRole(users, 'role_qc').map(user => user.uid), ['u1', 'u3']);
  });
});

describe('M27', () => {
  it('does not run recycle operations on initialization', () => {
    const source = readFileSync('src/app/features/config/components/config-general.component.ts', 'utf8');
    const init = source.slice(source.indexOf('ngOnInit()'), source.indexOf('ngOnDestroy()'));
    assert.match(init, /this.versionControl/);
    assert.doesNotMatch(init, /Recycle|deleteDoc|writeBatch|preview.load/);
  });

  it('refreshes just the changed group and falls back on old or missing metadata', () => {
    const before = configRevisions({ lastUpdated: 1, groupStamp: 1 });
    const next = configRevisions({ lastUpdated: 2, groupStamp: 2, safety: 1 });
    assert.deepEqual(changedConfigGroups(before, next), ['safety']);
    assert.deepEqual(changedConfigGroups(next, next), []);
    for (const meta of [{ lastUpdated: 3, groupStamp: 2, safety: 1 }, {}]) {
      assert.deepEqual(changedConfigGroups(next, configRevisions(meta)), ['print', 'safety', 'categories']);
    }
  });

  it('resumes after the last completed page and merges duplicate standards', async () => {
    const preview = new RecyclePreview('admin');
    await assert.rejects(preview.load(async (_, __, ___, after) => {
      if (after) throw new Error('offline');
      return Array.from({ length: 100 }, (_, i) => ({ id: String(i), data: {} }));
    }, () => true), /offline/);
    const rows = await preview.load(async (name, _, __, after) => {
      assert.equal(after, name === 'inventory' ? '99' : '');
      return [{ id: '100', data: {} }];
    }, () => true);
    assert.equal(rows.length, 102);
    await assert.rejects(new RecyclePreview('admin').load(async () => [], () => false), /SCOPE_CHANGED/);
  });

  it('detects embedded inventory references', () => {
    assert.ok(referencesInventory({ items: [{ ingredients: [{ name: 'A' }] }] }, new Set(['A'])));
  });

  it('blocks references, stale previews and revoked scopes', {
    skip: process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18876',
  }, async () => {
    const app = initializeApp({ projectId: 'demo-lims-gd1' }, 'preview');
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 18876);
    const base = 'artifacts/preview-' + Date.now();
    const items = [{ type: 'standard' as const, id: 'A', data: { _isDeleted: true } }];
    const ref = doc(db, base + '/reference_standards/A');
    try {
      await setDoc(ref, items[0].data);
      assert.equal(await canProceedWithRecycle(db, base, items, () => true), true);
      assert.equal(await canProceedWithRecycle(db, base, items, () => false), false);
      await setDoc(ref, { _isDeleted: false });
      assert.equal(await canProceedWithRecycle(db, base, items, () => true), false);
      await setDoc(ref, items[0].data);
      await setDoc(doc(db, base + '/standard_usages/U'), { standardId: 'A' });
      assert.equal(await canProceedWithRecycle(db, base, items, () => true), false);
    } finally {
      await terminate(db);
      await deleteApp(app);
    }
  });
});
