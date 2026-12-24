import '@angular/compiler';
import assert from 'node:assert/strict';
import { signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getFirestore, terminate, Timestamp, writeBatch } from 'firebase/firestore';
import { StandardCacheService } from '../src/app/features/standards/services/standard-cache.service';

// Local emulator only, with generated data. See docs/LIMS-Checklist-v3.md (GĐ4).
async function run() {
  const app = initializeApp({ projectId: 'demo-lims-gd4' });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 18876);
  const APP_ID = 'gd4-' + Date.now();
  const ref = (path: string) => doc(db, `artifacts/${APP_ID}/${path}`);
  try {
    // M06: 503 active rows over two pages, one without lastUpdated, plus rows that must stay hidden.
    for (let start = 0; start < 503; start += 400) {
      const batch = writeBatch(db);
      for (let i = start; i < Math.min(503, start + 400); i++) {
        batch.set(ref('reference_standards/s' + String(i).padStart(4, '0')), {
          name: 'S' + i, status: i % 2 ? 'IN_USE' : 'AVAILABLE', cas_number: '0050-00-0',
          ...(i === 502 ? {} : { lastUpdated: Timestamp.fromMillis(1_700_000_000_000 + i) }),
        });
      }
      await batch.commit();
    }
    const hidden = writeBatch(db);
    hidden.set(ref('reference_standards/x-hidden'), { status: 'AVAILABLE', _isDeleted: true });
    hidden.set(ref('reference_standards/x-deleted'), { status: 'DELETED' });
    await hidden.commit();
    const cache = Object.assign(Object.create(StandardCacheService.prototype), {
      cacheVersion: signal(0), fb: { db, APP_ID }, auth: { getDeltaCacheScope: () => 'a' }, readMonitor: { record() {} },
    }) as any;
    const first = await cache.loadCompleteActiveCatalogue();
    assert.equal(first.items.length, 503);
    assert.equal(new Set(first.items.map((item: any) => item.id)).size, 503);
    assert.ok(first.items.some((item: any) => item.id === 's0502' && !item.lastUpdated), 'rows without lastUpdated are exported');
    assert.ok(first.items.every((item: any) => item.cas_number === '0050-00-0'));
    assert.equal((await cache.loadCompleteActiveCatalogue(60_000)).reads, 0, 'filtering a verified list reads nothing');
    console.log('M06 passed');
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
