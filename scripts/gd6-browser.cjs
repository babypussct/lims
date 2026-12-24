// Phone-sized Chrome, nobody signed in: old QR links, revoked batches and what the page may read.
// Run like gd1-browser.cjs: fresh demo Auth/Firestore emulators and a local Angular build.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const projectId = 'demo-lims-gd6', appId = 'lims-cloud-fixed', origin = 'http://127.0.0.1:4179';
Object.assign(process.env, { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', GCLOUD_PROJECT: projectId });
require('../api/_lib/firebase-admin.ts').initializeFirebaseAdminIfNeeded();
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const db = getFirestore(), root = db.doc('artifacts/' + appId);
const dist = path.resolve(process.argv[2]);

async function main() {
  const labels = { approved: 'Đã duyệt', rejected: 'Bị từ chối', pending: 'Chờ duyệt' };
  const secret = 'NOI-BO-KHONG-CONG-KHAI';
  for (const status of Object.keys(labels)) {
    await root.collection('logs').doc('log-' + status).set({
      eventId: 'log-' + status, schemaVersion: 2, action: 'APPROVE_REQUEST', module: 'RESULT', auditClass: 'BUSINESS',
      publicTraceable: true, requestId: 'batch-' + status, targetType: 'REQUEST', targetId: 'batch-' + status, targetName: 'SOP thử', details: 'Duyệt yêu cầu: SOP thử',
      user: 'Người duyệt', actorName: 'Người duyệt', timestamp: Timestamp.now(),
      printData: { sop: { id: 'S', name: 'SOP thử', category: 'c' }, inputs: { sampleList: ['M01'], n_sample: 1 }, items: [], margin: 0 },
    });
    await root.collection('public_traceability').doc('batch-' + status).set({ requestId: 'batch-' + status, logId: 'log-' + status, status, updatedAt: Timestamp.now() });
    await root.collection('requests').doc('batch-' + status).set({ status, sopName: 'SOP thử', note: secret });
  }
  const server = require('node:http').createServer((_, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(require('node:fs').readFileSync(path.join(dist, 'index.html')));
  });
  await new Promise(resolve => server.listen(4179, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.addInitScript(id => {
      window.__LIMS_FIREBASE_EMULATOR__ = { projectId: id, firestoreHost: '127.0.0.1', firestorePort: 8080, authUrl: 'http://127.0.0.1:9099' };
    }, projectId);
    await ctx.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (['9099', '8080'].includes(url.port) || (url.origin === origin && url.pathname === '/')) return route.continue();
      if (url.origin !== origin || url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '{}' });
      const file = path.join(dist, url.pathname);
      return file.startsWith(dist + path.sep) ? route.fulfill({ path: file }).catch(() => route.abort()) : route.abort();
    });
    // One page at a time: Chrome allows six connections per HTTP/1.1 host, and each open
    // page keeps a Firestore stream to the emulator, so parallel pages starve each other.
    // The old QR holds the log id, newer ones the batch id: both must show the current status.
    for (const [status, label] of Object.entries(labels)) for (const prefix of ['log-', 'batch-']) {
      const page = await ctx.newPage();
      const problems = [];
      page.on('pageerror', error => problems.push(String(error)));
      page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.push(message.text().slice(0, 300)); });
      await page.goto(`${origin}/#/traceability/${prefix}${status}`);
      const badge = page.locator('section[aria-labelledby="traceability-hero-heading"]').getByText(label, { exact: true });
      await badge.first().waitFor({ timeout: 15_000 }).catch(async error => { console.log(prefix + status, (await page.locator('body').innerText()).slice(0, 700), problems.slice(-6)); await page.screenshot({ path: path.join(require('node:os').tmpdir(), 'gd6-phone.png') }); throw error; });
      const text = await page.locator('body').innerText();
      assert.ok(!text.includes(secret), 'internal data is not shown');
      if (status !== 'approved') assert.ok(!text.includes(labels.approved), `${prefix}${status} must not look approved`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${prefix}${status} overflows by ${overflow}px`);
      await page.close();
    }
    console.log('Phone QR passed');
  } finally {
    server.close();
    await browser.close();
    await db.terminate();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
