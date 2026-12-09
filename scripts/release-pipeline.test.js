const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  selectReleaseVersion,
  mergeReleaseHistory
} = require('./release-pipeline');
const {
  PRODUCTION_FIREBASE_PROJECT_ID,
  EMULATOR_PROJECT_ID,
  parseEnvCredentials,
  loadCredentials,
  resolveAuditBackendPolicy,
  validateAuditRuntimeBackend,
  isForbiddenFirebaseRequestUrl,
  resolveChromeBinary,
  computeBuildFingerprint,
  startStaticDistServer
} = require('./ui-zero-jump-audit');

const notes = {
  title: 'Release mới',
  highlights: ['Điểm nổi bật'],
  features: ['Tính năng'],
  improvements: ['Cải tiến'],
  fixes: ['Sửa lỗi']
};

test('release verification includes the credential-aware browser UI audit and names reachability accurately', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.match(pkg.scripts['release:verify'], /npm run test:ui-zero-jump/);
  assert.match(pkg.scripts.test, /test:reachability-audit/);
  assert.equal(pkg.scripts['test:coverage-audit'], 'npm run test:reachability-audit');

  const uiAudit = readFileSync('scripts/ui-zero-jump-audit.js', 'utf8');
  assert.match(uiAudit, /LIMS_UI_AUDIT_ENV_FILE/);
  assert.match(uiAudit, /LIMS_ADMIN_USERNAME/);
  assert.doesNotMatch(uiAudit, /\/Users\/otada\/\.codex\/secrets/);
});

test('re-running sync for the same prepared release does not bump again', () => {
  const result = selectReleaseVersion({
    currentVersion: '26.08.24-b04',
    headVersion: '26.08.24-b04',
    releaseNotes: notes,
    existingHistory: [{ version: 'v26.08.24-b04', ...notes }],
    now: new Date(2026, 7, 24, 12, 0, 0)
  });

  assert.equal(result.version, '26.08.24-b04');
  assert.equal(result.bumped, false);
});

test('an uncommitted version bump is reused after a partial release sync', () => {
  const result = selectReleaseVersion({
    currentVersion: '26.08.24-b05',
    headVersion: '26.08.24-b04',
    releaseNotes: notes,
    existingHistory: [],
    now: new Date(2026, 7, 24, 12, 0, 0)
  });

  assert.equal(result.version, '26.08.24-b05');
  assert.equal(result.bumped, false);
});

test('new release notes bump exactly one build number', () => {
  const result = selectReleaseVersion({
    currentVersion: '26.08.24-b04',
    headVersion: '26.08.24-b04',
    releaseNotes: notes,
    existingHistory: [{ version: 'v26.08.24-b04', title: 'Release cũ', highlights: [], features: [], improvements: [], fixes: [] }],
    now: new Date(2026, 7, 24, 12, 0, 0)
  });

  assert.equal(result.version, '26.08.24-b05');
  assert.equal(result.bumped, true);
});

test('release history preserves prior current releases and enriches sparse duplicates', () => {
  const current = { version: 'v26.08.24-b05', date: '24/8/2026', ...notes };
  const existing = [
    { version: 'v26.08.24-b04', date: '24/8/2026', title: 'Cập nhật hệ thống', highlights: [], features: [], improvements: [], fixes: [] },
    { version: 'v26.08.24-b02', date: '24/8/2026', title: 'Excel', highlights: ['Xem Excel'], features: [], improvements: [], fixes: [] }
  ];
  const legacy = [
    { version: 'v26.08.24-b04', date: '24/8/2026', title: 'Sửa changelog', highlights: ['Tự phục hồi changelog'], features: [], improvements: [], fixes: ['Không còn bản ghi rỗng'] },
    { version: 'v26.08.23-b01', date: '23/8/2026', title: 'Release trước', highlights: [], features: [], improvements: [], fixes: [] }
  ];

  const result = mergeReleaseHistory(current, existing, legacy);

  assert.deepEqual(result.map(item => item.version), [
    'v26.08.24-b05',
    'v26.08.24-b04',
    'v26.08.24-b02',
    'v26.08.23-b01'
  ]);
  assert.equal(result[1].title, 'Sửa changelog');
  assert.deepEqual(result[1].fixes, ['Không còn bản ghi rỗng']);
});

test('release history can recover a release that only exists in an older Git snapshot', () => {
  const current = { version: 'v26.08.24-b05', date: '24/8/2026', ...notes };
  const currentHistory = [
    { version: 'v26.08.24-b04', date: '24/8/2026', title: 'Sửa changelog', highlights: [], features: [], improvements: [], fixes: ['Đã sửa'] }
  ];
  const olderGitSnapshot = [
    { version: 'v26.08.24-b02', date: '24/8/2026', title: 'Excel', highlights: ['Xem Excel'], features: [], improvements: [], fixes: [] }
  ];

  const result = mergeReleaseHistory(current, currentHistory, olderGitSnapshot);

  assert.deepEqual(result.map(item => item.version), [
    'v26.08.24-b05',
    'v26.08.24-b04',
    'v26.08.24-b02'
  ]);
});

test('release:verify orders build -> UI audit -> release gate and CI workflow wires strict/skip modes', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const script = pkg.scripts['release:verify'];
  const buildPos = script.indexOf('npm run build');
  const auditPos = script.indexOf('npm run test:ui-zero-jump');
  const gatePos = script.indexOf('node scripts/release-gate.js verify');
  assert.equal(buildPos >= 0 && auditPos > buildPos && gatePos > auditPos, true);

  const workflow = readFileSync('.github/workflows/release-gate.yml', 'utf8');
  assert.match(workflow, /LIMS_UI_AUDIT_REQUIRED/);
  assert.match(workflow, /LIMS_UI_AUDIT_BACKEND:\s*emulator/);
  assert.match(workflow, /actions\/setup-java@v4/);
  assert.match(workflow, /SKIPPED/);
  assert.match(workflow, /browser-actions\/setup-chrome@v1/);
  assert.doesNotMatch(workflow, /LIMS_TEST_ADMIN_PASSWORD/);
});

test('UI audit backend policy defaults to emulator, blocks production by default, and validates runtime endpoints', () => {
  const defaultPolicy = resolveAuditBackendPolicy({});
  assert.equal(defaultPolicy.mode, 'emulator');
  assert.equal(defaultPolicy.blocked, false);
  assert.equal(defaultPolicy.allowProduction, false);
  assert.equal(defaultPolicy.expectedProjectId, EMULATOR_PROJECT_ID);

  const blockedProd = resolveAuditBackendPolicy({ LIMS_UI_AUDIT_BACKEND: 'production' });
  assert.equal(blockedProd.mode, 'production');
  assert.equal(blockedProd.blocked, true);
  assert.equal(blockedProd.reason, 'production_backend_blocked');

  const explicitProd = resolveAuditBackendPolicy({
    LIMS_UI_AUDIT_BACKEND: 'production',
    LIMS_UI_AUDIT_ALLOW_PROD: '1'
  });
  assert.equal(explicitProd.blocked, false);
  assert.equal(explicitProd.allowProduction, true);

  assert.throws(() => resolveAuditBackendPolicy({ LIMS_UI_AUDIT_BACKEND: 'invalid' }));

  const validRuntime = validateAuditRuntimeBackend({
    projectId: EMULATOR_PROJECT_ID,
    emulator: true,
    firestoreHost: '127.0.0.1:8080',
    authUrl: 'http://127.0.0.1:9099'
  }, defaultPolicy);
  assert.equal(validRuntime.mode, 'emulator');
  assert.equal(validRuntime.projectId, EMULATOR_PROJECT_ID);

  assert.throws(() => validateAuditRuntimeBackend({
    projectId: PRODUCTION_FIREBASE_PROJECT_ID,
    emulator: false,
    firestoreHost: null,
    authUrl: null
  }, defaultPolicy), /PRODUCTION BACKEND BLOCKED/);

  assert.throws(() => validateAuditRuntimeBackend({
    projectId: EMULATOR_PROJECT_ID,
    emulator: true,
    firestoreHost: 'firestore.googleapis.com:443',
    authUrl: 'http://127.0.0.1:9099'
  }, defaultPolicy), /non-loopback/);

  assert.throws(() => validateAuditRuntimeBackend({
    projectId: PRODUCTION_FIREBASE_PROJECT_ID,
    emulator: false
  }, resolveAuditBackendPolicy({ LIMS_UI_AUDIT_BACKEND: 'staging' })), /PRODUCTION BACKEND BLOCKED/);

  assert.equal(
    isForbiddenFirebaseRequestUrl('https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel', defaultPolicy),
    true
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', defaultPolicy),
    true
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('http://127.0.0.1:8080/v1/projects/demo-lims-ui-audit/databases/(default)/documents', defaultPolicy),
    false
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', defaultPolicy),
    false
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('http://127.0.0.1:8080/v1/projects/lims-cloud-by-otada/databases/(default)/documents', defaultPolicy),
    true
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('https://firestore.googleapis.com/v1/projects/lims-cloud-by-otada/databases/(default)/documents', resolveAuditBackendPolicy({ LIMS_UI_AUDIT_BACKEND: 'staging' })),
    true
  );
  assert.equal(
    isForbiddenFirebaseRequestUrl('https://firestore.googleapis.com/v1/projects/lims-cloud-by-otada/databases/(default)/documents', explicitProd),
    false
  );
});

test('resolveChromeBinary resolves cross-platform binaries and validates explicit override', () => {
  assert.throws(
    () => resolveChromeBinary({ CHROME_BIN: '/missing/chrome' }, 'linux', { existsSync: () => false }),
    /Chrome binary not found/
  );
  assert.equal(
    resolveChromeBinary({ CHROME_BIN: '/opt/chrome' }, 'linux', { existsSync: p => p === '/opt/chrome' }),
    '/opt/chrome'
  );
  assert.equal(
    resolveChromeBinary(
      { ProgramFiles: 'C:\\Program Files' },
      'win32',
      { existsSync: p => p.endsWith('chrome.exe') }
    ),
    path.win32.join('C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe')
  );
  assert.equal(
    resolveChromeBinary({}, 'darwin', { existsSync: p => p.includes('Google Chrome.app') }),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  );
  assert.equal(
    resolveChromeBinary({ PATH: '/usr/local/bin:/usr/bin' }, 'linux', { existsSync: p => p === '/usr/bin/chromium' }),
    '/usr/bin/chromium'
  );
});

test('parseEnvCredentials and loadCredentials support env vars, env files, and opt-out skip', () => {
  const parsed = parseEnvCredentials('export LIMS_ADMIN_USERNAME="tester"\nLIMS_ADMIN_PASSWORD=\'secret#1\'\n');
  assert.deepEqual(parsed, { username: 'tester', password: 'secret#1' });

  const skipped = loadCredentials(
    { LIMS_UI_AUDIT_DISABLE_DEFAULT_ENV: '1' },
    { existsSync: () => true, readFileSync: () => 'LIMS_TEST_ADMIN_USERNAME=x\nLIMS_TEST_ADMIN_PASSWORD=y\n' }
  );
  assert.equal(skipped, null);

  const fromEnv = loadCredentials({ LIMS_ADMIN_USERNAME: 'u1', LIMS_ADMIN_PASSWORD: 'p1' });
  assert.deepEqual(fromEnv, { username: 'u1', password: 'p1' });

  const fromFile = loadCredentials(
    { LIMS_UI_AUDIT_ENV_FILE: '/tmp/audit.env' },
    {
      existsSync: p => p === '/tmp/audit.env',
      readFileSync: () => 'LIMS_TEST_ADMIN_USERNAME=u2\nLIMS_TEST_ADMIN_PASSWORD=p2\n'
    }
  );
  assert.deepEqual(fromFile, { username: 'u2', password: 'p2' });
});

test('computeBuildFingerprint and startStaticDistServer handle assets, SPA fallback, and 404s', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lims-dist-test-'));
  let server = null;
  try {
    writeFileSync(path.join(tmpDir, 'index.html'), '<html><body>LIMS</body></html>', 'utf8');
    writeFileSync(path.join(tmpDir, 'univer-sheets.css'), '.univer{display:block}', 'utf8');
    mkdirSync(path.join(tmpDir, 'assets'));

    const fp1 = computeBuildFingerprint(tmpDir);
    assert.ok(fp1 && fp1.buildFingerprint.length === 64);

    writeFileSync(path.join(tmpDir, 'univer-sheets.css'), '.univer{display:flex}', 'utf8');
    const fp2 = computeBuildFingerprint(tmpDir);
    assert.notEqual(fp1.buildFingerprint, fp2.buildFingerprint);

    server = await startStaticDistServer(tmpDir);
    const cssRes = await fetch(`${server.baseUrl}/univer-sheets.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type') || '', /text\/css/);

    const spaRes = await fetch(`${server.baseUrl}/login`);
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /LIMS/);

    const missingAssetRes = await fetch(`${server.baseUrl}/missing-bundle.css`);
    assert.equal(missingAssetRes.status, 404);
  } finally {
    if (server) await server.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
