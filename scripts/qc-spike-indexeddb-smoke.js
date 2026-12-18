// Local, synthetic-only browser smoke + ST04 benchmark (2k / 10k / 50k).
// No Firebase, account, or Drive connection.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const esbuild = require('esbuild');

async function main() {
  const repo = path.resolve(__dirname, '..');
  const browser = process.env.CHROME_PATH || (process.platform === 'win32'
    ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe') : 'chromium');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'lims-qc-smoke-'));
  const runScaleBenchmark = process.argv.includes('--benchmark');
  let server, child, timer;
  try {
    const { outputFiles } = await esbuild.build({ stdin: { resolveDir: repo, loader: 'ts', contents: `
      import { QcSpikeIndexedDb } from './src/app/features/quality-control/archive/qc-spike-indexeddb';
      import { projectQcSpike } from './src/app/features/quality-control/archive/qc-spike-projector';
      import { queryArchive } from './src/app/features/quality-control/archive/qc-spike-repository';
      const assert = (ok, label) => { if (!ok) throw new Error(label); };
      const rejects = async (fn, message) => { try { await fn(); } catch (e) { assert(String(e).includes(message), String(e)); return; } throw new Error('Expected '+message); };
      async function makeSynthetic(count) {
        const stamp = '2026-12-17T00:00:00Z';
        const template = await projectQcSpike('synthetic',
          { id: 'r0', sopId: 'SOP-01', sopName: 'fixture', status: 'completed', analysisDate: '2026-12-17' },
          { kind: 'PRESENT', draft: { id: 'r0', requestId: 'r0', sopId: 'SOP-01', sopName: 'fixture', status: 'completed', updatedAt: stamp, updatedBy: 'synthetic', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 5 } } }, verifiedSourceRevision: stamp },
          stamp);
        if (count <= 2000) {
          return Promise.all(Array.from({ length: count }, (_, i) => {
            const id = 'r' + i;
            const day = String((i % 28) + 1).padStart(2, '0');
            const run = { id, sopId: 'SOP-01', sopName: 'fixture', status: 'completed', analysisDate: '2026-12-' + day };
            const draft = { id, requestId: id, sopId: run.sopId, sopName: run.sopName, status: 'completed', updatedAt: stamp, updatedBy: 'synthetic', page1Data: {}, resultData: { QC_SPIKE: { kqFip: i % 100 } } };
            return projectQcSpike('synthetic', run, { kind: 'PRESENT', draft, verifiedSourceRevision: stamp }, stamp);
          }));
        }
        // For 10k/50k filter & grouping CPU benchmark (no downsampling), clone valid structure with distinct IDs/dates.
        return Array.from({ length: count }, (_, i) => {
          const day = String((i % 28) + 1).padStart(2, '0');
          const month = String((i % 12) + 1).padStart(2, '0');
          return {
            ...template,
            run: { ...template.run, id: 'r' + i, analysisDate: '2026-' + month + '-' + day, inputs: { batchCode: 'B' + i, loai_mau: '' } },
          };
        });
      }
      async function smoke() {
        const scope = { appId: 'synthetic', uid: 'u1', permissionScope: 'qc' };
        const access = { scope, isCurrent: () => true };
        const other = { scope: { ...scope, uid: 'u2' }, isCurrent: () => true };
        const db = new QcSpikeIndexedDb();
        const second = new QcSpikeIndexedDb();
        const started = performance.now();
        const records = await makeSynthetic(2000);
        const generation = { generation: 1, manifestHash: 'a'.repeat(64), count: records.length, records, complete: true };
        assert(await db.read(access) === null, 'cold cache');
        // Test sharded staging -> atomic activation (v2 schema)
        await db.stageShard(access, 1, 'part-1', records.slice(0, 1000));
        await db.stageShard(access, 1, 'part-2', records.slice(1000));
        await db.activateStaged(access, { generation: 1, manifestHash: 'a'.repeat(64), complete: true, expectedCount: 2000 }, null);
        const activationMs = performance.now() - started;

        const warmStart = performance.now();
        const saved = await second.read(access);
        const groups = queryArchive(saved, { sopId: 'SOP-01' });
        const warmMs = performance.now() - warmStart;
        assert(saved.count === 2000 && groups.groups[0].points.length === 2000, 'warm parity');

        // 10 consecutive local filter changes (0 history reads)
        const filterStart = performance.now();
        for (let f = 0; f < 10; f++) {
          const res = queryArchive(saved, { start: '2026-12-01', end: '2026-12-15', sopId: 'SOP-01' });
          assert(res.records.length > 0, 'filtered non-empty');
        }
        const filter10xMs = performance.now() - filterStart;

        await db.writeSyncState(access, { generation: 1, etag: '"1:a"', lastCheckedAtMs: Date.now(), lastSyncedAtIso: '2026-12-17T00:00:00Z', complete: true });
        assert((await second.readSyncState(access))?.etag === '"1:a"', 'syncState persisted');
        assert(await db.read(other) === null, 'cross uid isolation');

        const race = await Promise.allSettled([db.activate(access, { ...generation, generation: 2 }, 1), second.activate(access, { ...generation, generation: 3 }, 1)]);
        assert(race.filter(r => r.status === 'fulfilled').length === 1, 'CAS only one winner');
        const current = await db.read(access);
        assert([2,3].includes(current.generation), 'CAS committed generation');
        await rejects(() => db.activate(access, { ...generation, generation: 4, count: 1 }, current.generation), 'INVALID_ARCHIVE_GENERATION');
        assert((await second.read(access)).generation === current.generation, 'failed activation preserved current');
        await rejects(() => db.read({ scope, isCurrent: () => false }), 'ARCHIVE_ACCESS_CHANGED');

        // Alter provenance without changing qcRevision; full generation digest must catch this & readOrRebuild must recover cleanly.
        const rawDb = await new Promise((resolve, reject) => {
          const request = indexedDB.open('lims_qc_spike_archive_v1', 2);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          await new Promise((resolve, reject) => {
            const tx = rawDb.transaction('generations', 'readwrite');
            const store = tx.objectStore('generations');
            const request = store.get(JSON.stringify([scope.appId, scope.uid, scope.permissionScope]));
            request.onsuccess = () => {
              const row = request.result;
              row.data.records[0].sourceRevision = '2026-12-16T00:00:00Z';
              store.put(row);
            };
            tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
          });
        } finally { rawDb.close(); }
        await rejects(() => db.read(access), 'ARCHIVE_CACHE_INTEGRITY');
        const rebuilt = await db.readOrRebuild(access);
        assert(rebuilt.rebuilt === true && rebuilt.generation === null, 'readOrRebuild purged corrupted cache');
        await db.purgeAll();
        assert(await second.read(access) === null, 'purgeAll observed by second connection');

        const scaleBench = {};
        if (${runScaleBenchmark ? 'true' : 'false'}) {
          for (const n of [2000, 10000, 50000]) {
            const recs = await makeSynthetic(n);
            const g = { generation: 1, manifestHash: 'b'.repeat(64), count: recs.length, records: recs, complete: true };
            const t0 = performance.now();
            const qAll = queryArchive(g, {});
            const t1 = performance.now();
            const qFiltered = queryArchive(g, { start: '2026-06-01', end: '2026-06-30', sopId: 'SOP-01' });
            const t2 = performance.now();
            assert(qAll.groups[0].points.length === n, 'no downsampling at ' + n);
            scaleBench[n] = {
              fullGroupMs: Math.round(t1 - t0),
              monthFilterMs: Math.round(t2 - t1),
              monthMatched: qFiltered.records.length,
            };
          }
        }
        return {
          records: records.length,
          activationMs: Math.round(activationMs),
          warmReadAndGroupMs: Math.round(warmMs),
          filter10xMs: Math.round(filter10xMs),
          checks: 13,
          scaleBench,
        };
      }
      smoke().then(result => fetch('/result', { method:'POST', body:JSON.stringify({ok:true,...result}) }), error => fetch('/result', { method:'POST', body:JSON.stringify({ok:false,error:String(error)}) }));
    ` }, bundle: true, platform: 'browser', format: 'iife', write: false, logLevel: 'warning' });
    const result = new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><script src="/fixture.js"></script>'); }
        else if (req.url === '/fixture.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(outputFiles[0].contents); }
        else if (req.url === '/result' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => { body += chunk; if (body.length > 65536) req.destroy(); });
          req.on('end', () => { res.end('ok'); try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
        } else { res.writeHead(404); res.end(); }
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        child = spawn(browser, ['--headless=new', '--no-first-run', '--disable-background-networking', '--disable-sync',
          '--disable-extensions', '--disable-gpu', `--user-data-dir=${path.join(temp, 'profile')}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
        child.once('error', reject);
        child.once('exit', code => reject(new Error(`Browser exited before smoke result (${code})`)));
        timer = setTimeout(() => reject(new Error('Browser smoke timed out')), 120000);
      });
    });
    const report = await result;
    assert.equal(report.ok, true, JSON.stringify(report));
    console.log('QC IndexedDB browser smoke passed', JSON.stringify(report));
  } finally {
    clearTimeout(timer);
    if (child && child.exitCode === null) child.kill();
    if (server) { server.closeAllConnections(); server.close(); }
    try { await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch (error) { console.warn('Temporary browser profile cleanup failed:', error.message); }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
