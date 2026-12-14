const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const PRODUCTION_FIREBASE_PROJECT_ID = 'lims-cloud-by-otada';
const EMULATOR_PROJECT_ID = 'demo-lims-ui-audit';
const FIREBASE_CLI_VERSION = '14.27.0';
const EMULATOR_AUDIT_CREDENTIALS = Object.freeze({
  username: 'ui-audit-admin@lims.com',
  password: 'AuditPass123!',
});
const PRODUCTION_BLOCKED_URL_PATTERNS = Object.freeze([
  'https://firestore.googleapis.com/*',
  'https://*.firestore.googleapis.com/*',
  'https://identitytoolkit.googleapis.com/*',
  'https://securetoken.googleapis.com/*',
  'https://*.firebaseio.com/*',
  'https://firebaseinstallations.googleapis.com/*',
  'http://firestore.googleapis.com/*',
  'http://identitytoolkit.googleapis.com/*',
  'http://securetoken.googleapis.com/*',
  `*${PRODUCTION_FIREBASE_PROJECT_ID}*`,
]);
const PRODUCTION_FIREBASE_HOST_RE = /(^|\.)(firestore|identitytoolkit|securetoken|firebaseinstallations)\.googleapis\.com$|(^|\.)firebaseio\.com$/i;

const REQUIRED_AUDIT_STATES = [
  'state1_public',
  'state2_expanded',
  'state3_collapsed',
  'state4_mobile',
  'state5_dark',
  'state6_print',
  'state7_sop_editor_responsive',
];

const DEFAULT_REPORT_PATH = path.resolve('artifacts', 'ui-zero-jump-audit.json');

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function isEnvFlagEnabled(value) {
  return String(value || '').trim() === '1';
}

function parseEnvCredentials(content) {
  let adminUser = '';
  let adminPass = '';
  let testUser = '';
  let testPass = '';
  for (const line of String(content || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sep = trimmed.indexOf('=');
    if (sep === -1) continue;
    const key = trimmed.slice(0, sep).trim().replace(/^export\s+/, '');
    let val = trimmed.slice(sep + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key === 'LIMS_ADMIN_USERNAME') adminUser = val.trim();
    else if (key === 'LIMS_ADMIN_PASSWORD') adminPass = val;
    else if (key === 'LIMS_TEST_ADMIN_USERNAME') testUser = val.trim();
    else if (key === 'LIMS_TEST_ADMIN_PASSWORD') testPass = val;
  }
  const username = adminUser || testUser;
  const password = adminPass || testPass;
  return username && password ? { username, password } : null;
}

function resolveChromeBinary(
  env = process.env,
  platform = process.platform,
  deps = { existsSync: fs.existsSync },
) {
  const configured = (env.CHROME_BIN || env.PUPPETEER_EXECUTABLE_PATH || '').trim();
  if (configured) {
    if (!deps.existsSync(configured)) {
      throw new Error(`Chrome binary not found at configured path: ${configured}`);
    }
    return configured;
  }

  const candidates = [];
  if (platform === 'win32') {
    for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LocalAppData]) {
      if (!root) continue;
      candidates.push(
        path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.win32.join(root, 'Chromium', 'Application', 'chrome.exe'),
        path.win32.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      );
    }
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'microsoft-edge'];
    const pathDirs = (env.PATH || '').split(path.posix.delimiter).filter(Boolean);
    for (const dir of [...pathDirs, '/usr/bin', '/usr/local/bin', '/snap/bin']) {
      for (const name of names) {
        candidates.push(path.posix.join(dir, name));
      }
    }
  }

  for (const candidate of candidates) {
    if (candidate && deps.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveDistBrowserDir(rootDir = process.cwd(), existsSyncFn = fs.existsSync) {
  for (const rel of [path.join('dist', 'lims-cloud-pro', 'browser'), path.join('dist', 'lims-cloud-pro')]) {
    const candidate = path.join(rootDir, rel);
    if (existsSyncFn(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}

function computeBuildFingerprint(distDir, fsImpl = fs) {
  if (!distDir) return null;
  const indexPath = path.join(distDir, 'index.html');
  if (!fsImpl.existsSync(indexPath)) return null;

  const hash = createHash('sha256');
  hash.update(fsImpl.readFileSync(indexPath));
  const entries = fsImpl.readdirSync(distDir)
    .filter(name => /\.(?:js|mjs|css)$/i.test(name))
    .sort();
  for (const name of entries) {
    const fullPath = path.join(distDir, name);
    const stat = fsImpl.statSync(fullPath);
    if (stat.isFile()) {
      hash.update(`|${name}:${stat.size}`);
    }
  }
  return {
    distDir,
    buildFingerprint: hash.digest('hex'),
    buildMtimeMs: fsImpl.statSync(indexPath).mtimeMs,
  };
}

function readGitHead(rootDir = process.cwd()) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim() || null;
  } catch {
    return null;
  }
}

function startStaticDistServer(distDir, options = {}) {
  const disableServiceWorker = options.disableServiceWorker === true;
  return new Promise((resolve, reject) => {
    const indexPath = path.join(distDir, 'index.html');
    const server = http.createServer((req, res) => {
      try {
        const rawUrl = (req.url || '/').split('?')[0];
        let decodedPath;
        try {
          decodedPath = decodeURIComponent(rawUrl);
        } catch {
          res.writeHead(400);
          res.end('Bad Request');
          return;
        }
        const relPath = decodedPath.replace(/^\/+/, '') || 'index.html';
        if (disableServiceWorker && (relPath === 'ngsw-worker.js' || relPath === 'firebase-messaging-sw.js')) {
          res.writeHead(404);
          res.end('Service Worker disabled during isolated UI audit');
          return;
        }
        const candidate = path.resolve(distDir, relPath);
        const relCheck = path.relative(distDir, candidate);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        let targetPath = candidate;
        if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
          if (path.extname(relPath)) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          targetPath = indexPath;
        }

        const ext = path.extname(targetPath).toLowerCase();
        const contentType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
        const body = fs.readFileSync(targetPath);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
        });
        res.end(body);
      } catch {
        res.writeHead(500);
        res.end('Internal Server Error');
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Failed to bind static audit server port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(done => {
          if (typeof server.closeIdleConnections === 'function') {
            server.closeIdleConnections();
          }
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          const timer = setTimeout(done, 1500);
          timer.unref?.();
          server.close(() => {
            clearTimeout(timer);
            done();
          });
        }),
      });
    });
  });
}

function writeAuditReport(reportPath, payload) {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(payload, null, 2), 'utf8');
}

function loadCredentials(env = process.env, deps = { existsSync: fs.existsSync, readFileSync: fs.readFileSync }) {
  const username = (env.LIMS_ADMIN_USERNAME || env.LIMS_TEST_ADMIN_USERNAME || '').trim();
  const password = env.LIMS_ADMIN_PASSWORD || env.LIMS_TEST_ADMIN_PASSWORD || '';
  if (username && password) return { username, password };

  const envPath = (env.LIMS_UI_AUDIT_ENV_FILE || '').trim();
  if (envPath) {
    if (!deps.existsSync(envPath)) {
      throw new Error(`UI audit credentials file not found at ${envPath}`);
    }
    const parsed = parseEnvCredentials(deps.readFileSync(envPath, 'utf8'));
    if (!parsed) {
      throw new Error('LIMS_ADMIN_USERNAME or LIMS_ADMIN_PASSWORD missing in credentials file');
    }
    return parsed;
  }

  if (!isEnvFlagEnabled(env.LIMS_UI_AUDIT_DISABLE_DEFAULT_ENV) && deps.existsSync('.env.test.local')) {
    return parseEnvCredentials(deps.readFileSync('.env.test.local', 'utf8'));
  }

  return null;
}

function resolveAuditBackendPolicy(env = process.env) {
  const rawMode = String(env.LIMS_UI_AUDIT_BACKEND || '').trim().toLowerCase();
  const mode = rawMode || 'emulator';
  if (!['emulator', 'staging', 'production'].includes(mode)) {
    throw new Error(`Invalid LIMS_UI_AUDIT_BACKEND "${rawMode}". Expected "emulator", "staging", or "production".`);
  }
  const allowProduction = isEnvFlagEnabled(env.LIMS_UI_AUDIT_ALLOW_PROD);
  const blocked = mode === 'production' && !allowProduction;
  return {
    mode,
    allowProduction,
    blocked,
    reason: blocked ? 'production_backend_blocked' : null,
    expectedProjectId: mode === 'emulator'
      ? (String(env.LIMS_UI_AUDIT_EMULATOR_PROJECT_ID || EMULATOR_PROJECT_ID).trim() || EMULATOR_PROJECT_ID)
      : null,
  };
}

function isLoopbackHostPort(value) {
  return typeof value === 'string' && /^(127\.0\.0\.1|localhost):\d+$/.test(value.trim().toLowerCase());
}

function isLoopbackHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && !!parsed.port;
  } catch {
    return false;
  }
}

function validateAuditRuntimeBackend(runtimeBackend, policy) {
  if (!runtimeBackend || typeof runtimeBackend !== 'object' || !runtimeBackend.projectId) {
    throw new Error('[BACKEND VERIFICATION FAILED] Could not determine active Firebase backend from runtime window.__limsFirebaseBackend.');
  }

  const projectId = String(runtimeBackend.projectId).trim();
  const isEmulator = runtimeBackend.emulator === true;
  const isProduction = projectId === PRODUCTION_FIREBASE_PROJECT_ID && !isEmulator;

  if (policy.mode === 'emulator') {
    if (!isEmulator || projectId === PRODUCTION_FIREBASE_PROJECT_ID) {
      throw new Error(
        `[PRODUCTION BACKEND BLOCKED] UI audit requires Firebase Emulator, but runtime connected to projectId=${projectId} (emulator=${isEmulator}).`
      );
    }
    if (!isLoopbackHostPort(runtimeBackend.firestoreHost) || !isLoopbackHttpUrl(runtimeBackend.authUrl)) {
      throw new Error(
        `[BACKEND VERIFICATION FAILED] Emulator runtime reported non-loopback endpoints: firestore=${runtimeBackend.firestoreHost}, auth=${runtimeBackend.authUrl}.`
      );
    }
    return {
      mode: 'emulator',
      projectId,
      emulator: true,
      firestoreHost: runtimeBackend.firestoreHost,
      authUrl: runtimeBackend.authUrl,
    };
  }

  if (isProduction && !policy.allowProduction) {
    throw new Error(
      `[PRODUCTION BACKEND BLOCKED] Runtime connected to production Firebase project "${PRODUCTION_FIREBASE_PROJECT_ID}". ` +
      'Serving a production build on localhost still targets production Firestore; use emulator mode (default) or staging build.'
    );
  }

  return {
    mode: isEmulator ? 'emulator' : (isProduction ? 'production' : 'staging'),
    projectId,
    emulator: isEmulator,
    firestoreHost: runtimeBackend.firestoreHost || null,
    authUrl: runtimeBackend.authUrl || null,
  };
}

function isForbiddenFirebaseRequestUrl(url, policy) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  if (!policy.allowProduction && lower.includes(PRODUCTION_FIREBASE_PROJECT_ID)) {
    return true;
  }
  if (policy.mode === 'emulator') {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (host === '127.0.0.1' || host === 'localhost') return false;
      return PRODUCTION_FIREBASE_HOST_RE.test(host);
    } catch {
      return PRODUCTION_FIREBASE_HOST_RE.test(lower);
    }
  }
  return false;
}

function parseHostPort(raw, defaultHost = '127.0.0.1') {
  const cleaned = String(raw || '').trim().replace(/^https?:\/\//i, '');
  const match = /^([^:]+):(\d+)$/.exec(cleaned);
  if (!match) return null;
  const host = match[1].toLowerCase() === 'localhost' ? '127.0.0.1' : match[1];
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host: host || defaultHost, port };
}

function isJavaAvailable() {
  const result = spawnSync('java', ['-version'], { stdio: 'ignore', windowsHide: true });
  return !result.error && result.status === 0;
}

function toFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value && typeof value === 'object' && typeof value.__firestoreTimestamp === 'string') {
    return { timestampValue: value.__firestoreTimestamp };
  }
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toFirestoreValue) } };
  }
  if (typeof value === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

async function waitForHttpPort(url, timeoutMs = 45000, shouldAbort = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shouldAbort?.()) return false;
    try {
      await fetch(url, { signal: AbortSignal.timeout(1500) });
      return true;
    } catch {
      if (shouldAbort?.()) return false;
      await sleep(300);
    }
  }
  return false;
}

function buildEmulatorSpawnOptions({
  cwd = process.cwd(),
  env = process.env,
  platform = process.platform,
} = {}) {
  return {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Own POSIX process group so stop() kills npx, its /bin/sh wrapper, and firebase CLI together.
    detached: platform !== 'win32',
    windowsHide: true,
    env: { ...env, METADATA_SERVER_DETECTION: 'none' },
  };
}

function buildChromeSpawnOptions({ platform = process.platform } = {}) {
  return {
    stdio: 'ignore',
    detached: platform !== 'win32',
    windowsHide: true,
  };
}

function closeStreamSafely(stream, onData) {
  if (!stream) return;
  try {
    if (onData) {
      if (typeof stream.off === 'function') stream.off('data', onData);
      else if (typeof stream.removeListener === 'function') stream.removeListener('data', onData);
    }
    stream.pause?.();
    stream.destroy?.();
    stream.unref?.();
  } catch {}
}

function isProcessAlive(pid, killFn = process.kill) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    killFn(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function isProcessGroupAlive(pgid, killFn = process.kill) {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  try {
    killFn(-pgid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

async function collectHubEmulatorPids(hubUrl, fetchImpl = fetch) {
  if (!hubUrl) return [];
  try {
    const res = await fetchImpl(`${hubUrl}/emulators`, { signal: AbortSignal.timeout(1000) });
    if (!res.ok) return [];
    const payload = await res.json();
    const pids = new Set();
    if (payload && typeof payload === 'object') {
      for (const entry of Object.values(payload)) {
        const pid = entry?.pid;
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
          pids.add(pid);
        }
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

function waitForProcessTargetsExit(proc, {
  pgid = 0,
  extraPids = [],
  timeoutMs = 5000,
  pollIntervalMs = 50,
  killFn = process.kill,
} = {}) {
  const isProcStillRunning = () => !!proc && proc.exitCode === null && proc.signalCode === null;
  const anyTargetAlive = () => isProcStillRunning()
    || (pgid > 0 && isProcessGroupAlive(pgid, killFn))
    || extraPids.some(pid => isProcessAlive(pid, killFn));

  if (!anyTargetAlive() || timeoutMs <= 0) {
    return Promise.resolve(!anyTargetAlive());
  }

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;
    let deadlineTimer = null;

    const finish = (exited) => {
      if (settled) return;
      settled = true;
      if (pollTimer) clearInterval(pollTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
      proc?.removeListener?.('exit', check);
      proc?.removeListener?.('close', check);
      resolve(exited);
    };

    const check = () => {
      if (!anyTargetAlive()) finish(true);
    };

    proc?.once?.('exit', check);
    proc?.once?.('close', check);
    pollTimer = setInterval(check, pollIntervalMs);
    deadlineTimer = setTimeout(() => finish(!anyTargetAlive()), timeoutMs);
    check();
  });
}

async function terminateProcessTree(proc, {
  platform = process.platform,
  graceTimeoutMs = 6000,
  killTimeoutMs = 2000,
  pollIntervalMs = 50,
  extraPids = [],
  onStdoutData,
  onStderrData,
  killFn = process.kill,
  spawnSyncFn = spawnSync,
} = {}) {
  if (!proc) return;
  const uniqueExtraPids = [...new Set(
    extraPids.filter(pid => Number.isInteger(pid) && pid > 0 && pid !== process.pid && pid !== proc.pid)
  )];

  try {
    if (platform === 'win32') {
      if (proc.pid) {
        try {
          spawnSyncFn('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch {}
      }
      for (const pid of uniqueExtraPids) {
        if (isProcessAlive(pid, killFn)) {
          try {
            spawnSyncFn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
          } catch {}
        }
      }
      await waitForProcessTargetsExit(proc, {
        extraPids: uniqueExtraPids,
        timeoutMs: killTimeoutMs,
        pollIntervalMs,
        killFn,
      });
      return;
    }

    const pgid = Number.isInteger(proc.pid) && proc.pid > 0 ? proc.pid : 0;
    const sendSignal = (target, signal) => {
      try {
        killFn(target, signal);
        return true;
      } catch {
        return false;
      }
    };

    if (pgid > 0) {
      if (!sendSignal(-pgid, 'SIGTERM') && proc.exitCode === null && proc.signalCode === null) {
        try { proc.kill?.('SIGTERM'); } catch {}
      }
    }

    // firebase-tools spawns Java emulators with detached: true (separate PGID), so also signal them if parent group is gone.
    if (pgid === 0 || !isProcessGroupAlive(pgid, killFn)) {
      for (const pid of uniqueExtraPids) {
        if (isProcessAlive(pid, killFn)) sendSignal(pid, 'SIGTERM');
      }
    }

    const exited = await waitForProcessTargetsExit(proc, {
      pgid,
      extraPids: uniqueExtraPids,
      timeoutMs: graceTimeoutMs,
      pollIntervalMs,
      killFn,
    });

    if (!exited) {
      if (pgid > 0) sendSignal(-pgid, 'SIGKILL');
      if (proc.exitCode === null && proc.signalCode === null) {
        try { proc.kill?.('SIGKILL'); } catch {}
      }
      for (const pid of uniqueExtraPids) {
        if (isProcessAlive(pid, killFn)) sendSignal(pid, 'SIGKILL');
      }
      await waitForProcessTargetsExit(proc, {
        pgid,
        extraPids: uniqueExtraPids,
        timeoutMs: killTimeoutMs,
        pollIntervalMs,
        killFn,
      });
    }
  } finally {
    closeStreamSafely(proc.stdout, onStdoutData);
    closeStreamSafely(proc.stderr, onStderrData);
    try { proc.unref?.(); } catch {}
  }
}

async function startFirebaseEmulatorsForAudit(projectId = EMULATOR_PROJECT_ID) {
  const existingFs = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST);
  const existingAuth = parseHostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  if (existingFs && existingAuth) {
    return {
      projectId,
      firestoreHost: existingFs.host,
      firestorePort: existingFs.port,
      authHost: existingAuth.host,
      authPort: existingAuth.port,
      authUrl: `http://${existingAuth.host}:${existingAuth.port}`,
      stop: async () => {},
    };
  }

  if (!isJavaAvailable()) {
    throw new Error('Java runtime is required to run Firebase Firestore/Auth Emulators for UI audit.');
  }

  const [authPort, firestorePort, hubPort] = await Promise.all([
    getFreePort(),
    getFreePort(),
    getFreePort(),
  ]);

  const tempConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lims-ui-audit-emu-'));
  const tempConfigPath = path.join(tempConfigDir, 'firebase.json');
  fs.writeFileSync(tempConfigPath, JSON.stringify({
    firestore: {
      rules: path.resolve('firestore.rules'),
      indexes: path.resolve('firestore.indexes.json'),
    },
    emulators: {
      auth: { host: '127.0.0.1', port: authPort },
      firestore: { host: '127.0.0.1', port: firestorePort },
      hub: { host: '127.0.0.1', port: hubPort },
      ui: { enabled: false },
    },
  }, null, 2), 'utf8');

  const npxCmd = process.platform === 'win32'
    ? {
        executable: process.execPath,
        prefixArgs: [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js')],
      }
    : { executable: 'npx', prefixArgs: [] };

  let stderrTail = '';
  const emuProc = spawn(
    npxCmd.executable,
    [
      ...npxCmd.prefixArgs,
      '--yes',
      '--package',
      `firebase-tools@${FIREBASE_CLI_VERSION}`,
      'firebase',
      '--project',
      projectId,
      '--config',
      tempConfigPath,
      'emulators:start',
      '--only',
      'auth,firestore',
    ],
    buildEmulatorSpawnOptions()
  );
  let emuExitedEarly = false;
  emuProc.once('exit', () => { emuExitedEarly = true; });
  const appendLog = (chunk) => {
    stderrTail = (stderrTail + String(chunk)).slice(-2000);
  };
  emuProc.stdout?.on('data', appendLog);
  emuProc.stderr?.on('data', appendLog);

  const hubUrl = `http://127.0.0.1:${hubPort}`;
  let knownEmulatorPids = [];
  let stopPromise = null;
  const stop = () => {
    if (stopPromise) return stopPromise;
    stopPromise = (async () => {
      const liveHubPids = await collectHubEmulatorPids(hubUrl);
      const extraPids = liveHubPids.length > 0 ? liveHubPids : knownEmulatorPids;
      await terminateProcessTree(emuProc, {
        extraPids,
        onStdoutData: appendLog,
        onStderrData: appendLog,
      });
      try { fs.rmSync(tempConfigDir, { recursive: true, force: true }); } catch {}
    })();
    return stopPromise;
  };

  const [authReady, fsReady] = await Promise.all([
    waitForHttpPort(`http://127.0.0.1:${authPort}/`, 60000, () => emuExitedEarly),
    waitForHttpPort(`http://127.0.0.1:${firestorePort}/`, 60000, () => emuExitedEarly),
  ]);
  if (!authReady || !fsReady) {
    await stop();
    throw new Error(`Firebase Emulators did not start in time (auth=${authReady}, firestore=${fsReady}). Output: ${stderrTail}`);
  }
  knownEmulatorPids = await collectHubEmulatorPids(hubUrl);

  return {
    projectId,
    firestoreHost: '127.0.0.1',
    firestorePort,
    authHost: '127.0.0.1',
    authPort,
    authUrl: `http://127.0.0.1:${authPort}`,
    stop,
  };
}

async function seedEmulatorAuditFixtures(emu, creds = EMULATOR_AUDIT_CREDENTIALS) {
  const email = creds.username.includes('@') ? creds.username : `${creds.username}@lims.com`;
  const signUpRes = await fetch(
    `${emu.authUrl}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: creds.password, returnSecureToken: true }),
    }
  );
  let uid;
  if (signUpRes.ok) {
    const data = await signUpRes.json();
    uid = data.localId;
  } else {
    const signInRes = await fetch(
      `${emu.authUrl}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: creds.password, returnSecureToken: true }),
      }
    );
    if (!signInRes.ok) {
      throw new Error(`Failed to provision emulator audit user: HTTP ${signUpRes.status}/${signInRes.status}`);
    }
    const data = await signInRes.json();
    uid = data.localId;
  }

  const nowIso = new Date().toISOString();
  const nowTs = { __firestoreTimestamp: nowIso };
  const nowMs = Date.now();
  const todayIso = formatLocalDate(new Date());
  const appPrefix = 'artifacts/lims-cloud-fixed';

  const putDoc = async (docPath, obj) => {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const url = `http://${emu.firestoreHost}:${emu.firestorePort}/v1/projects/${emu.projectId}/databases/(default)/documents/${docPath}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      throw new Error(`Failed seeding emulator doc ${docPath}: HTTP ${res.status} ${await res.text()}`);
    }
  };

  await Promise.all([
    putDoc(`${appPrefix}/users/${uid}`, {
      uid,
      email,
      displayName: 'UI Audit Admin',
      role: 'manager',
      permissions: ['*'],
      localPasswordConfigured: true,
      createdAt: nowTs,
    }),
    putDoc(`${appPrefix}/roles_config/role_staff_default`, {
      name: 'Nhân viên mặc định',
      permissions: ['inventory_view', 'standard_view', 'sop_view', 'recipe_view', 'standard_request'],
      isSystemRole: true,
    }),
    putDoc(`${appPrefix}/roles_config/role_lab_technician`, {
      name: 'Kiểm nghiệm viên',
      permissions: ['inventory_view', 'inventory_edit', 'standard_view', 'recipe_view', 'sop_view', 'batch_run', 'standard_request'],
      isSystemRole: true,
    }),
    putDoc(`${appPrefix}/system/metadata`, {
      inventory: nowMs,
      standards: nowMs,
      config: nowMs,
    }),
    putDoc(`${appPrefix}/config/print`, {
      footerText: 'Cam kết sử dụng đúng mục đích.',
      showSignature: false,
    }),
    putDoc(`${appPrefix}/config/safety`, {
      defaultMargin: 10,
      rules: {},
    }),
    putDoc(`${appPrefix}/config/categories`, {
      items: [
        { id: 'reagent', name: 'Hóa chất thông dụng' },
        { id: 'solvent', name: 'Dung môi (Solvent)' },
      ],
    }),
    putDoc(`${appPrefix}/config/general`, {
      maintenanceMode: false,
      activityFeedV2: true,
    }),
    putDoc(`${appPrefix}/inventory/inv-audit-1`, {
      name: 'Acetonitrile HPLC',
      stock: 5000,
      unit: 'mL',
      category: 'solvent',
      threshold: 500,
      _isDeleted: false,
      lastUpdated: nowTs,
    }),
    putDoc(`${appPrefix}/sops/sop-audit-1`, {
      name: 'SOP Kiểm Nghiệm Audit',
      ref: 'QT-AUD-01',
      category: 'GC-MS/MS',
      version: '1.0',
      isArchived: false,
      consumables: [{ name: 'inv-audit-1', displayName: 'Acetonitrile HPLC', baseQty: 10, unit: 'mL', type: 'per_sample' }],
      targets: [{ id: 'T1', name: 'Atrazine', lod: 0.01, loq: 0.03, unit: 'mg/kg' }],
      lastUpdated: nowTs,
    }),
    putDoc(`${appPrefix}/reference_standards/std-audit-1`, {
      name: 'Atrazine',
      internal_id: 'A001',
      lot_number: 'LOT-AUD-01',
      cas_number: '1912-24-9',
      product_code: 'P-AUD-01',
      manufacturer: 'Dr. Ehrenstorfer',
      status: 'AVAILABLE',
      lifecycle_status: 'ACTIVE',
      current_amount: 100,
      initial_amount: 100,
      unit: 'mg',
      expiry_date: '2027-06-30',
      received_date: '2026-01-15',
      storage_condition: '2-8°C',
      search_key: 'atrazine a001 lot-aud-01 1912-24-9 p-aud-01',
      _isDeleted: false,
      lastUpdated: nowTs,
    }),
    putDoc(`${appPrefix}/requests/req-audit-1`, {
      sopId: 'sop-audit-1',
      sopName: 'SOP Kiểm Nghiệm Audit',
      sopRef: 'QT-AUD-01',
      status: 'approved',
      user: 'UI Audit Admin',
      createdByUid: uid,
      analysisDate: todayIso,
      sampleList: ['M-AUD-01', 'M-AUD-02'],
      targetIds: ['T1'],
      targetNames: { T1: 'Atrazine' },
      items: [],
      timestamp: nowTs,
      approvedAt: nowTs,
      lastUpdated: nowTs,
      _isDeleted: false,
    }),
    putDoc(`${appPrefix}/daily_checklists/${todayIso}`, {
      schemaVersion: 1,
      analysisDate: todayIso,
      entries: {
        'req-audit-1': {
          requestId: 'req-audit-1',
          sopId: 'sop-audit-1',
          sopName: 'SOP Kiểm Nghiệm Audit',
          sopRef: 'QT-AUD-01',
          status: 'approved',
          approvedAt: nowMs,
          ownerName: 'UI Audit Admin',
          samples: [
            { sampleId: 'M-AUD-01', targetIds: ['T1'], targetNames: ['Atrazine'] },
            { sampleId: 'M-AUD-02', targetIds: ['T1'], targetNames: ['Atrazine'] },
          ],
          fallbackTargetIds: ['T1'],
          targetNamesSnapshot: { T1: 'Atrazine' },
        },
      },
      updatedAt: nowTs,
    }),
    putDoc(`${appPrefix}/standard_requests/sreq-audit-1`, {
      standardId: 'std-audit-1',
      internalId: 'A001',
      standardName: 'Atrazine',
      lotNumber: 'LOT-AUD-01',
      requestedBy: uid,
      requestedByName: 'UI Audit Admin',
      requestDate: nowMs,
      createdAt: nowMs,
      updatedAt: nowMs,
      purpose: 'Audit fixture',
      status: 'COMPLETED',
      totalAmountUsed: 1,
      _isDeleted: false,
      lastUpdated: nowTs,
    }),
  ]);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function formatLocalDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();

    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method && this.listeners.has(msg.method)) {
        for (const handler of this.listeners.get(msg.method)) {
          try { handler(msg.params || {}); } catch {}
        }
      }
    };

    this.ws.onclose = () => {
      for (const [id, { reject }] of this.pending) {
        reject(new Error(`CDP WebSocket closed unexpectedly while awaiting message ${id}`));
      }
      this.pending.clear();
    };

    this.ws.onerror = (err) => {
      for (const [id, { reject }] of this.pending) {
        reject(new Error(`CDP WebSocket error while awaiting message ${id}`));
      }
      this.pending.clear();
    };
  }

  waitOpen() {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      const onOpen = () => {
        this.ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = (e) => {
        this.ws.removeEventListener('open', onOpen);
        reject(e);
      };
      this.ws.addEventListener('open', onOpen, { once: true });
      this.ws.addEventListener('error', onError, { once: true });
    });
  }

  close() {
    for (const [, { reject }] of this.pending) {
      try { reject(new Error('CDP WebSocket closed')); } catch {}
    }
    this.pending.clear();
    this.listeners.clear();
    this.ws.onmessage = null;
    this.ws.onclose = null;
    this.ws.onerror = null;
    try {
      this.ws.close();
    } catch (e) {}
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
  }

  send(method, params = {}, timeoutMs = 25000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout (${timeoutMs}ms) awaiting method: ${method}`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });

      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async eval(expression, timeoutMs = 25000) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }, timeoutMs);

    if (res.exceptionDetails) {
      throw new Error(`Runtime.evaluate exception: ${JSON.stringify(res.exceptionDetails.text || res.exceptionDetails)}`);
    }
    return res.result.value;
  }
}

async function setDesktopViewport(client) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(250);
  const vp = await client.eval(`
    (() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
    }))()
  `);
  if (vp.innerWidth !== 1440 || vp.innerHeight !== 900) {
    throw new Error(`[VIEWPORT FAILED] Expected 1440x900 desktop viewport, but got ${vp.innerWidth}x${vp.innerHeight}`);
  }
  return vp;
}

const ROUTE_FIXTURES = [
  // Family 1: Full-Width Authenticated
  { path: '/inventory', family: 'fullwidth', expectedHash: '#/inventory', expectedTitle: 'Quản lý kho hóa chất', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/standards', family: 'fullwidth', expectedHash: '#/standards', expectedTitle: 'Quản lý chất chuẩn đối chiếu', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/standard-requests', family: 'fullwidth', expectedHash: '#/standard-requests', expectedTitle: 'Quản lý yêu cầu chất chuẩn', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/standard-usage', family: 'fullwidth', expectedHash: '#/standard-usage', expectedTitle: 'Nhật ký dùng chuẩn', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/results', family: 'fullwidth', expectedHash: '#/results', expectedTitle: 'Tra cứu và quản lý kết quả mẻ chạy', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/requests', family: 'fullwidth', expectedHash: '#/requests', expectedTitle: 'Quản lý yêu cầu', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/documents', family: 'fullwidth', expectedHash: '#/documents', expectedTitle: 'Phiếu giao nhận mẫu', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/daily-checklist', family: 'fullwidth', expectedHash: '#/daily-checklist', expectedTitle: 'Bảng theo dõi mẫu ngày', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  // Recipes uses the admin Settings shell without the master-data sub-navigation.
  { path: '/recipes', family: 'settings-admin', expectedHash: '#/settings/recipes', expectedTitle: 'Thư viện công thức', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/settings/data/master/target-groups', family: 'settings-master', expectedHash: '#/settings/data/master/target-groups', expectedTitle: 'Quản lý nhóm chỉ tiêu', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/settings/data/master/analytes', family: 'settings-master', expectedHash: '#/settings/data/master/analytes', expectedTitle: 'Thư viện chỉ tiêu gốc', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/stats', family: 'fullwidth', expectedHash: '#/stats', expectedTitle: 'Báo cáo quản trị', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/calculator', family: 'fullwidth', expectedHash: '#/calculator', expectedTitle: 'Thư viện quy trình và công thức', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },

  // Family 2: Settings Master Data (inside the shared Settings top shell)
  { path: '/settings/data/master/matrices', family: 'settings-master', expectedHash: '#/settings/data/master/matrices', expectedTitle: 'Quản lý nền mẫu phân tích', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/settings/data/master/devices', family: 'settings-master', expectedHash: '#/settings/data/master/devices', expectedTitle: 'Quản lý thiết bị phân tích', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },
  { path: '/settings/data/master/sample-descriptions', family: 'settings-master', expectedHash: '#/settings/data/master/sample-descriptions', expectedTitle: 'Danh mục mô tả mẫu', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '.app-content-scroll', expectedAppShell: true },

  // Family 3: Public Standalone (Signed-out canvas)
  { path: '/privacy-policy', family: 'public', expectedHash: '#/privacy-policy', expectedTitle: 'Chính sách bảo mật và quyền riêng tư', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '[data-public-scroll-owner]', isPublic: true, expectedAppShell: false },
  { path: '/terms-of-service', family: 'public', expectedHash: '#/terms-of-service', expectedTitle: 'Điều khoản sử dụng', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '[data-public-scroll-owner]', isPublic: true, expectedAppShell: false },
  { path: '/changelog', family: 'public', expectedHash: '#/changelog', expectedTitle: 'Nhật ký cập nhật', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: '[data-public-scroll-owner]', isPublic: true, expectedAppShell: false },

  // Standalone Topology
  { path: '/traceability', family: 'standalone', expectedHash: '#/traceability', expectedTitle: 'Truy xuất nguồn gốc', requiredHooks: ['icon', 'title', 'subtitle'], scrollOwner: 'window', expectedAppShell: false }
];

const MOBILE_DASHBOARD_FIXTURE = {
  path: '/dashboard',
  family: 'mobile-dashboard',
  expectedHash: '#/dashboard',
  expectedTitlePattern: /^Xin chào, .+!$/,
  expectedSubtitle: 'Bàn làm việc cá nhân · Xử lý việc ưu tiên hoặc tiếp tục công việc đang thực hiện.',
  requiredHooks: ['title', 'subtitle'],
  forbiddenHooks: ['icon'],
  scrollOwner: '.app-content-scroll',
  expectedAppShell: true
};

async function isServerReachable(baseUrl) {
  try {
    const res = await fetch(baseUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return false;
    const html = await res.text();
    return html.includes('<app-root');
  } catch {
    return false;
  }
}

async function preflightCheck(baseUrl) {
  try {
    const res = await fetch(baseUrl, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    const html = await res.text();
    if (!html.includes('<app-root')) {
      throw new Error(`Reachable but does not contain <app-root> marker.`);
    }
  } catch (err) {
    console.error(`\n[PREFLIGHT ERROR] App server is not reachable at ${baseUrl}.`);
    console.error(`Please ensure 'npm start' is running in another terminal or build dist/lims-cloud-pro first.\nReason: ${err.message}\n`);
    throw err;
  }
}

async function run() {
  const strictRequired = isEnvFlagEnabled(process.env.LIMS_UI_AUDIT_REQUIRED);
  const distDir = resolveDistBrowserDir();
  const buildInfo = computeBuildFingerprint(distDir);
  const gitHead = readGitHead();

  let backendPolicy;
  try {
    backendPolicy = resolveAuditBackendPolicy(process.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeAuditReport(DEFAULT_REPORT_PATH, {
      status: 'failed',
      reason: 'invalid_backend_policy',
      strictRequired,
      timestamp: new Date().toISOString(),
      buildFingerprint: buildInfo?.buildFingerprint ?? null,
      gitHead,
    });
    console.error(`[UI Zero Jump] FAILED: ${message}`);
    process.exitCode = 1;
    return;
  }

  if (backendPolicy.blocked) {
    writeAuditReport(DEFAULT_REPORT_PATH, {
      status: 'failed',
      reason: 'production_backend_blocked',
      strictRequired,
      timestamp: new Date().toISOString(),
      buildFingerprint: buildInfo?.buildFingerprint ?? null,
      gitHead,
      backend: { mode: 'production', projectId: PRODUCTION_FIREBASE_PROJECT_ID, emulator: false, productionBlocked: true },
    });
    console.error(
      `[UI Zero Jump] BLOCKED: Refusing to run UI audit against production Firebase (${PRODUCTION_FIREBASE_PROJECT_ID}). ` +
      'Use default emulator mode (LIMS_UI_AUDIT_BACKEND=emulator) or staging build.'
    );
    process.exitCode = 1;
    return;
  }

  let creds = null;
  let credsError = null;
  if (backendPolicy.mode === 'emulator') {
    creds = EMULATOR_AUDIT_CREDENTIALS;
  } else {
    try {
      creds = loadCredentials();
    } catch (error) {
      credsError = error instanceof Error ? error.message : String(error);
    }
  }

  if (!creds) {
    const status = strictRequired ? 'failed' : 'skipped';
    const reason = credsError || 'missing_credentials';
    writeAuditReport(DEFAULT_REPORT_PATH, {
      status,
      reason,
      strictRequired,
      timestamp: new Date().toISOString(),
      buildFingerprint: buildInfo?.buildFingerprint ?? null,
      gitHead,
    });
    if (strictRequired) {
      console.error(`[UI Zero Jump] FAILED: LIMS_UI_AUDIT_REQUIRED=1 but credentials are unavailable (${reason}).`);
      process.exitCode = 1;
      return;
    }
    console.log(`[UI Zero Jump] SKIPPED: ${credsError || 'set LIMS_ADMIN_USERNAME/LIMS_ADMIN_PASSWORD or LIMS_UI_AUDIT_ENV_FILE to run authenticated browser checks.'}`);
    return;
  }

  let chromeBin = null;
  let browserError = null;
  try {
    chromeBin = resolveChromeBinary();
  } catch (error) {
    browserError = error instanceof Error ? error.message : String(error);
  }

  if (!chromeBin) {
    const status = strictRequired ? 'failed' : 'skipped';
    const reason = browserError || 'missing_browser';
    writeAuditReport(DEFAULT_REPORT_PATH, {
      status,
      reason,
      strictRequired,
      timestamp: new Date().toISOString(),
      buildFingerprint: buildInfo?.buildFingerprint ?? null,
      gitHead,
    });
    if (strictRequired) {
      console.error(`[UI Zero Jump] FAILED: Chrome/Chromium executable not found (${reason}).`);
      process.exitCode = 1;
      return;
    }
    console.log(`[UI Zero Jump] SKIPPED: Chrome/Chromium executable not found (${reason}).`);
    return;
  }

  let emulatorHandle = null;
  if (backendPolicy.mode === 'emulator') {
    try {
      console.log(`[ZeroJump Audit] Starting isolated Firebase Auth + Firestore Emulators (${backendPolicy.expectedProjectId})...`);
      emulatorHandle = await startFirebaseEmulatorsForAudit(backendPolicy.expectedProjectId);
      await seedEmulatorAuditFixtures(emulatorHandle, creds);
      console.log(`[ZeroJump Audit] Emulators ready (Firestore ${emulatorHandle.firestoreHost}:${emulatorHandle.firestorePort}, Auth ${emulatorHandle.authUrl}).`);
    } catch (error) {
      if (emulatorHandle) {
        try { await emulatorHandle.stop(); } catch {}
        emulatorHandle = null;
      }
      const reason = error instanceof Error ? error.message : String(error);
      const status = strictRequired ? 'failed' : 'skipped';
      writeAuditReport(DEFAULT_REPORT_PATH, {
        status,
        reason: 'emulator_unavailable',
        detail: reason,
        strictRequired,
        timestamp: new Date().toISOString(),
        buildFingerprint: buildInfo?.buildFingerprint ?? null,
        gitHead,
        backend: { mode: 'emulator', projectId: backendPolicy.expectedProjectId, emulator: true, productionBlocked: true },
      });
      if (strictRequired) {
        console.error(`[UI Zero Jump] FAILED: Emulator startup failed and fallback to production is blocked (${reason}).`);
        process.exitCode = 1;
        return;
      }
      console.log(`[UI Zero Jump] SKIPPED: Emulator unavailable (${reason}). Production Firestore was NOT contacted.`);
      return;
    }
  }

  let staticServer = null;
  let serverMode = 'external';
  let baseUrl = (process.env.UI_AUDIT_BASE_URL || '').trim();
  try {
    if (baseUrl) {
      await preflightCheck(baseUrl);
    } else if (await isServerReachable('http://127.0.0.1:4200')) {
      baseUrl = 'http://127.0.0.1:4200';
      serverMode = 'external-4200';
    } else if (distDir) {
      staticServer = await startStaticDistServer(distDir, { disableServiceWorker: true });
      baseUrl = staticServer.baseUrl;
      serverMode = 'static-dist';
      console.log(`[ZeroJump Audit] Serving production build (${distDir}) at ${baseUrl}`);
    } else {
      baseUrl = 'http://127.0.0.1:4200';
      await preflightCheck(baseUrl);
    }
  } catch (error) {
    if (staticServer) {
      try { await staticServer.close(); } catch {}
    }
    if (emulatorHandle) {
      try { await emulatorHandle.stop(); } catch {}
    }
    process.exitCode = 1;
    return;
  }

  const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lims-zero-jump-'));
  const cdpPort = await getFreePort();
  const chromeArgs = [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tempProfileDir}`,
    '--window-size=1440,900',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    'about:blank',
  ];

  console.log(`[ZeroJump Audit] Launching browser (${chromeBin}) on port ${cdpPort} with isolated profile: ${tempProfileDir}`);
  const chromeProc = spawn(chromeBin, chromeArgs, buildChromeSpawnOptions());

  let cleanupPromise = null;
  const cleanup = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      await terminateProcessTree(chromeProc, {
        graceTimeoutMs: 2000,
        killTimeoutMs: 1500,
      });
      if (staticServer) {
        try { await staticServer.close(); } catch (e) {}
      }
      if (emulatorHandle) {
        try { await emulatorHandle.stop(); } catch (e) {}
      }
      try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (e) {}
    })();
    return cleanupPromise;
  };

  const onSigint = () => { void cleanup().finally(() => process.exit(1)); };
  const onSigterm = () => { void cleanup().finally(() => process.exit(1)); };
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);

  let client = null;
  const blockedProductionRequests = [];
  const recentConsoleErrors = [];
  const auditReportData = {
    status: 'failed',
    strictRequired,
    timestamp: new Date().toISOString(),
    buildFingerprint: buildInfo?.buildFingerprint ?? null,
    gitHead,
    baseUrl,
    serverMode,
    chromeBin,
    backend: {
      mode: backendPolicy.mode,
      projectId: emulatorHandle?.projectId || null,
      emulator: !!emulatorHandle,
      firestoreHost: emulatorHandle ? `${emulatorHandle.firestoreHost}:${emulatorHandle.firestorePort}` : null,
      authUrl: emulatorHandle?.authUrl || null,
      productionBlocked: !backendPolicy.allowProduction,
      productionRequestsAttempted: 0,
    },
    states: {}
  };

  try {
    let wsUrl = null;
    for (let i = 0; i < 25; i++) {
      await sleep(400);
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await res.json();
        const page = list.find((item) => item.type === 'page');
        if (page && page.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch (e) {}
    }

    if (!wsUrl) throw new Error(`Failed to find Page target on Chrome DevTools port ${cdpPort}`);

    client = new CdpClient(wsUrl);
    await client.waitOpen();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Network.enable');
    await client.send('Network.setBypassServiceWorker', { bypass: true });

    client.on('Runtime.consoleAPICalled', (params) => {
      if (params?.type === 'error' || params?.type === 'warning') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300);
        if (text) {
          recentConsoleErrors.push(`[${params.type}] ${text}`);
          if (recentConsoleErrors.length > 16) recentConsoleErrors.shift();
        }
      }
    });
    client.on('Page.frameNavigated', (params) => {
      const frameUrl = params?.frame?.url;
      if (frameUrl && !params?.frame?.parentId) {
        recentConsoleErrors.push(`[frameNavigated] ${frameUrl}`);
        if (recentConsoleErrors.length > 16) recentConsoleErrors.shift();
      }
    });

    if (emulatorHandle) {
      await client.send('Network.setBlockedURLs', { urls: [...PRODUCTION_BLOCKED_URL_PATTERNS, '*/ngsw-worker.js'] });
      const injectedConfig = {
        projectId: emulatorHandle.projectId,
        firestoreHost: emulatorHandle.firestoreHost,
        firestorePort: emulatorHandle.firestorePort,
        authUrl: emulatorHandle.authUrl,
      };
      await client.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.__LIMS_FIREBASE_EMULATOR__ = ${JSON.stringify(injectedConfig)};`,
      });
    } else if (!backendPolicy.allowProduction) {
      await client.send('Network.setBlockedURLs', { urls: [`*${PRODUCTION_FIREBASE_PROJECT_ID}*`, '*/ngsw-worker.js'] });
    }

    client.on('Network.requestWillBeSent', (params) => {
      const url = params?.request?.url;
      if (isForbiddenFirebaseRequestUrl(url, backendPolicy)) {
        blockedProductionRequests.push(url);
      }
    });

    // 14-Step Stabilization & Measurement Helper
    async function measureRoute(fixture) {
      // Step 1: SPA Hash Navigation
      await client.eval(`window.location.hash = '${fixture.path}';`);

      // Step 2 & 3: Wait for expected hash & assert no redirect
      let navigated = false;
      for (let w = 0; w < 30; w++) {
        await sleep(150);
        const hash = await client.eval('window.location.hash');
        if (hash === fixture.expectedHash) {
          navigated = true;
          break;
        }
        if (hash === '#/403' || (hash === '#/dashboard' && fixture.path !== '/dashboard')) {
          throw new Error(`[ROUTE REDIRECT] Navigation to ${fixture.path} redirected to ${hash}`);
        }
      }
      if (!navigated) {
        const curHash = await client.eval('window.location.hash');
        throw new Error(`[HASH TIMEOUT] Expected ${fixture.expectedHash} but got ${curHash}`);
      }

      // Step 4: Route Identity Assertion (wait for Angular lazy component swap)
      let identityOk = false;
      let lastTitle = '';
      let lastSubtitle = '';
      for (let i = 0; i < 35; i++) {
        const identity = await client.eval(`
          (() => {
            const titleEl = document.querySelector('[data-page-header-title]');
            const subEl = document.querySelector('[data-page-header-subtitle]');
            return {
              title: titleEl ? titleEl.textContent.trim() : '',
              subtitle: subEl ? subEl.textContent.trim() : '',
            };
          })()
        `);
        lastTitle = identity.title;
        lastSubtitle = identity.subtitle;

        let titleMatches = false;
        if (fixture.expectedTitle !== undefined) {
          titleMatches = (identity.title === fixture.expectedTitle);
        } else if (fixture.expectedTitlePattern !== undefined) {
          titleMatches = fixture.expectedTitlePattern.test(identity.title);
        }

        let subtitleMatches = true;
        if (fixture.expectedSubtitle !== undefined) {
          subtitleMatches = (identity.subtitle === fixture.expectedSubtitle);
        }

        if (titleMatches && subtitleMatches) {
          identityOk = true;
          break;
        }
        await sleep(120);
      }

      if (!identityOk) {
        if (fixture.expectedTitle !== undefined && lastTitle !== fixture.expectedTitle) {
          throw new Error(`[TITLE MISMATCH] ${fixture.path}: expected '${fixture.expectedTitle}' but got '${lastTitle}'`);
        } else if (fixture.expectedTitlePattern !== undefined && !fixture.expectedTitlePattern.test(lastTitle)) {
          throw new Error(`[TITLE PATTERN MISMATCH] ${fixture.path}: '${lastTitle}' does not match ${fixture.expectedTitlePattern}`);
        } else if (fixture.expectedSubtitle !== undefined && lastSubtitle !== fixture.expectedSubtitle) {
          throw new Error(`[SUBTITLE MISMATCH] ${fixture.path}: expected '${fixture.expectedSubtitle}' but got '${lastSubtitle}'`);
        }
      }

      // Step 4b: Topology Assertion (Fail-closed)
      if (fixture.expectedAppShell !== undefined) {
        const hasAppShell = await client.eval(`document.querySelector('app-shell') !== null`);
        if (hasAppShell !== fixture.expectedAppShell) {
          throw new Error(`[TOPOLOGY FAILED] ${fixture.path}: expected app-shell=${fixture.expectedAppShell}, but actual is ${hasAppShell}`);
        }
      }

      // Step 5: Reset scroll
      const scrollResult = await client.eval(`
        (() => {
          window.scrollTo(0, 0);
          const winOk = window.scrollY === 0;
          const ownerSelector = ${JSON.stringify(fixture.scrollOwner)};
          let ownerOk = true;
          if (ownerSelector && ownerSelector !== 'window') {
            const el = document.querySelector(ownerSelector);
            if (!el) return { winOk, ownerFound: false };
            el.scrollTop = 0;
            ownerOk = el.scrollTop === 0;
          }
          return { winOk, ownerFound: true, ownerOk };
        })()
      `);
      if (!scrollResult.ownerFound) {
        throw new Error(`[SCROLL OWNER MISSING] ${fixture.path}: scroll owner '${fixture.scrollOwner}' not found`);
      }
      if (!scrollResult.winOk || !scrollResult.ownerOk) {
        throw new Error(`[SCROLL RESET FAILED] ${fixture.path}: could not reset scroll to 0`);
      }

      // Step 6: Wait skeleton/loading disappear
      for (let s = 0; s < 25; s++) {
        const loading = await client.eval(`
          !!document.querySelector('.route-progress, .route-loading-layer, .cl-skeleton-grid')
        `);
        if (!loading) break;
        await sleep(150);
      }

      // Step 7: Wait fonts ready
      await client.eval(`(async () => { if (document.fonts) await document.fonts.ready; })()`);

      // Step 8: Wait CSS transitions (duration-200 / duration-300) and layout quiescence
      await sleep(300);
      await client.eval(`
        new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      `);

      for (let q = 0; q < 25; q++) {
        const motionDiff = await client.eval(`
          (async () => {
            const h = document.querySelector('app-page-header');
            if (!h) return 999;
            const r1 = h.getBoundingClientRect();
            await new Promise(r => setTimeout(r, 100));
            const r2 = h.getBoundingClientRect();
            return Math.abs(r1.top - r2.top) + Math.abs(r1.left - r2.left) + Math.abs(r1.height - r2.height);
          })()
        `);
        if (motionDiff <= 0.1) break;
        await sleep(60);
      }

      // Step 9: Verify required hooks uniqueness & visibility
      const hookCheck = await client.eval(`
        (() => {
          const req = ${JSON.stringify(fixture.requiredHooks || [])};
          const forb = ${JSON.stringify(fixture.forbiddenHooks || [])};
          const errors = [];

          for (const h of req) {
            const els = Array.from(document.querySelectorAll('[data-page-header-' + h + ']')).filter(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            if (els.length !== 1) {
              errors.push('Hook [' + h + '] visible count expected 1 but got ' + els.length);
            }
          }

          for (const h of forb) {
            const els = Array.from(document.querySelectorAll('[data-page-header-' + h + ']')).filter(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            if (els.length > 0) {
              errors.push('Forbidden hook [' + h + '] found visible (' + els.length + ')');
            }
          }

          return errors;
        })()
      `);
      if (hookCheck.length > 0) {
        throw new Error(`[HOOK ASSERTION FAILED] ${fixture.path}: ${hookCheck.join(', ')}`);
      }

      // Steps 10-13: Measure 1, wait 150ms, Measure 2, assert convergence
      const measurement = await client.eval(`
        (async () => {
          function serialize(r) {
            if (!r) return null;
            return {
              left: Number(r.left.toFixed(2)),
              top: Number(r.top.toFixed(2)),
              width: Number(r.width.toFixed(2)),
              height: Number(r.height.toFixed(2)),
            };
          }

          function getCoords() {
            const icon = document.querySelector('[data-page-header-icon]');
            const title = document.querySelector('[data-page-header-title]');
            const subtitle = document.querySelector('[data-page-header-subtitle]');
            const host = document.querySelector('app-page-header');
            return {
              icon: serialize(icon ? icon.getBoundingClientRect() : null),
              title: serialize(title ? title.getBoundingClientRect() : null),
              subtitle: serialize(subtitle ? subtitle.getBoundingClientRect() : null),
              host: serialize(host ? host.getBoundingClientRect() : null),
              scrollSpill: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            };
          }

          const m1 = getCoords();
          await new Promise(r => setTimeout(r, 150));
          const m2 = getCoords();

          const nonConverged = [];
          const req = ${JSON.stringify(fixture.requiredHooks || [])};
          const dims = ['left', 'top', 'width', 'height'];

          for (const h of req) {
            if (m1[h] && m2[h]) {
              for (const d of dims) {
                const diff = Math.abs(m1[h][d] - m2[h][d]);
                if (diff > 0.5) {
                  nonConverged.push(h + '.' + d + ' diff=' + diff.toFixed(2) + 'px');
                }
              }
            }
          }

          return { m1, m2, nonConverged };
        })()
      `);

      if (measurement.nonConverged.length > 0) {
        throw new Error(`[CONVERGENCE FAILED] ${fixture.path}: ${measurement.nonConverged.join(', ')}`);
      }

      // Step 14: Overflow check
      if (measurement.m2.scrollSpill) {
        throw new Error(`[HORIZONTAL OVERFLOW] ${fixture.path} caused document scroll overflow`);
      }

      return measurement.m2;
    }

    // =========================================================================
    // STATE 1: PUBLIC SIGNED-OUT CANVAS
    // =========================================================================
    console.log('\n================ STATE 1: PUBLIC SIGNED-OUT CANVAS ================');
    const vp1 = await setDesktopViewport(client);
    console.log(`  [Viewport] Confirmed desktop viewport: ${vp1.innerWidth}x${vp1.innerHeight} (1440x900)`);

    await client.send('Page.navigate', { url: `${baseUrl}/#/privacy-policy` });
    await sleep(2500);

    // Verify the ACTUAL Firebase backend at runtime (not just baseUrl).
    let runtimeBackend = null;
    for (let i = 0; i < 30; i++) {
      runtimeBackend = await client.eval(`window.__limsFirebaseBackend || null`);
      if (runtimeBackend && runtimeBackend.projectId) break;
      await sleep(200);
    }
    const verifiedBackend = validateAuditRuntimeBackend(runtimeBackend, backendPolicy);
    auditReportData.backend = {
      ...auditReportData.backend,
      ...verifiedBackend,
      productionBlocked: !backendPolicy.allowProduction,
      productionRequestsAttempted: blockedProductionRequests.length,
    };
    console.log(
      `  [Backend] Verified runtime Firebase backend: mode=${verifiedBackend.mode}, projectId=${verifiedBackend.projectId}, emulator=${verifiedBackend.emulator}`
    );
    if (blockedProductionRequests.length > 0 && !backendPolicy.allowProduction) {
      throw new Error(
        `[PRODUCTION BACKEND BLOCKED] Attempted ${blockedProductionRequests.length} forbidden Firebase request(s): ${blockedProductionRequests.slice(0, 3).join(', ')}`
      );
    }

    const publicFixtures = ROUTE_FIXTURES.filter((f) => f.isPublic);
    const publicResults = [];

    for (const fixture of publicFixtures) {
      // Assert Signed-Out Topology
      const topo = await client.eval(`
        (() => ({
          hasAppShell: !!document.querySelector('app-shell'),
          hasNavPanel: !!document.querySelector('app-navigation-panel'),
          hasHeader: !!document.querySelector('app-page-header'),
          hasPublicWrapper: !!document.querySelector('[data-public-scroll-owner]')
        }))()
      `);
      if (topo.hasAppShell || topo.hasNavPanel || !topo.hasHeader || !topo.hasPublicWrapper) {
        throw new Error(`[PUBLIC TOPOLOGY FAILED] ${fixture.path}: expected signed-out canvas outside app-shell`);
      }

      const res = await measureRoute(fixture);
      publicResults.push({ fixture, res });
      console.log(`  [Public] ${fixture.path.padEnd(22)} | Icon: (${res.icon.left.toFixed(1)}, ${res.icon.top.toFixed(1)}) | Title: (${res.title.left.toFixed(1)}, ${res.title.top.toFixed(1)}) | Zero Jump: OK`);
    }

    // Assert Family 3 Zero Jump
    for (const hook of ['icon', 'title', 'subtitle']) {
      const lefts = publicResults.map((r) => r.res[hook].left);
      const tops = publicResults.map((r) => r.res[hook].top);
      const deltaX = Math.max(...lefts) - Math.min(...lefts);
      const deltaY = Math.max(...tops) - Math.min(...tops);
      if (deltaX > 1.0 || deltaY > 1.0) {
        throw new Error(`[ZERO JUMP FAILED] Family 3 (${hook}): ΔX=${deltaX.toFixed(2)}px, ΔY=${deltaY.toFixed(2)}px > 1.0px`);
      }
    }
    console.log('  └─> Family 3 Public Zero Jump: PASS (Δ <= 1.0px on all hooks)');
    auditReportData.states.state1_public = {
      viewport: { width: vp1.innerWidth, height: vp1.innerHeight },
      routes: publicResults.map(r => ({ path: r.fixture.path, coords: r.res }))
    };

    // =========================================================================
    // AUTHENTICATION PHASE
    // =========================================================================
    console.log('\n[Authentication] Authenticating via Admin credentials...');
    await client.send('Page.navigate', { url: `${baseUrl}/#/dashboard` });
    await sleep(2500);

    await client.eval(`
      (async () => {
        const tabs = Array.from(document.querySelectorAll('app-login button'));
        const accountTab = tabs.find(b => /tài khoản/i.test(b.textContent || ''));
        if (accountTab) accountTab.click();
        await new Promise(r => setTimeout(r, 400));

        const uInput = document.querySelector('input[name="email"], input[type="text"], input[type="email"]');
        const pInput = document.querySelector('input[name="password"], input[type="password"]');

        if (uInput && pInput) {
          uInput.value = ${JSON.stringify(creds.username)};
          uInput.dispatchEvent(new Event('input', { bubbles: true }));
          uInput.dispatchEvent(new Event('change', { bubbles: true }));

          pInput.value = ${JSON.stringify(creds.password)};
          pInput.dispatchEvent(new Event('input', { bubbles: true }));
          pInput.dispatchEvent(new Event('change', { bubbles: true }));

          await new Promise(r => setTimeout(r, 200));

          const submitBtn = Array.from(document.querySelectorAll('app-login button')).find(b => b.textContent.includes('Đăng nhập'));
          if (submitBtn) submitBtn.click();
        }
      })()
    `);

    let inAppShell = false;
    for (let w = 0; w < 30; w++) {
      await sleep(800);
      inAppShell = await client.eval(`!!document.querySelector('app-shell')`);
      if (inAppShell) break;
    }
    if (!inAppShell) throw new Error('[AUTH FAILED] Could not enter app-shell after admin login');
    console.log('  └─> Authentication successful! User is in app-shell.');

    // Helper: Set Sidebar State via Visible UI Controls (Strict Criteria >=255px / <=65px)
    async function setSidebarState(targetState) { // 'expanded' | 'collapsed'
      const expected = targetState === 'expanded'
        ? (w) => w >= 255
        : (w) => w <= 65;

      let curWidth = null;
      for (let i = 0; i < 60; i++) {
        curWidth = await client.eval(`
          (() => {
            const panel = document.querySelector('[data-navigation-panel]');
            return panel ? panel.getBoundingClientRect().width : null;
          })()
        `);
        if (curWidth !== null && expected(curWidth)) {
          return curWidth;
        }
        await sleep(150);
      }

      if (curWidth === null) {
        throw new Error(`[SIDEBAR PANEL MISSING] Navigation panel did not become measurable for target state ${targetState}`);
      }

      const clicked = await client.eval(`
        (() => {
          const btns = Array.from(document.querySelectorAll('button[aria-label="Mở rộng sidebar"], button[aria-label="Thu gọn sidebar"]')).filter(b => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (btns.length > 0) {
            btns[0].click();
            return true;
          }
          return false;
        })()
      `);
      if (!clicked) throw new Error(`[SIDEBAR TOGGLE MISSING] Visible sidebar toggle not found while panel width was ${curWidth}px`);

      let finalWidth = null;
      for (let w = 0; w < 30; w++) {
        await sleep(100);
        finalWidth = await client.eval(`
          (() => {
            const panel = document.querySelector('[data-navigation-panel]');
            return panel ? panel.getBoundingClientRect().width : null;
          })()
        `);
        if (finalWidth !== null && expected(finalWidth)) {
          break;
        }
      }

      if (finalWidth === null || !expected(finalWidth)) {
        throw new Error(`[SIDEBAR STATE FAILED] Expected ${targetState} (${targetState === 'expanded' ? '>=255px' : '<=65px'}), but final panel width was ${finalWidth}px`);
      }

      return finalWidth;
    }

    // =========================================================================
    // STATE 2: AUTHENTICATED EXPANDED DESKTOP (1440x900)
    // =========================================================================
    console.log('\n================ STATE 2: AUTHENTICATED EXPANDED DESKTOP ================');
    const vp2 = await setDesktopViewport(client);
    console.log(`  [Viewport] Confirmed desktop viewport: ${vp2.innerWidth}x${vp2.innerHeight} (1440x900)`);
    const expandedWidth = await setSidebarState('expanded');
    console.log(`  [Sidebar] Confirmed expanded width: ${expandedWidth}px (>= 255px)`);

    const authFixtures = ROUTE_FIXTURES.filter((f) => !f.isPublic);
    const state2Results = new Map();

    for (const fixture of authFixtures) {
      const res = await measureRoute(fixture);
      if (!state2Results.has(fixture.family)) state2Results.set(fixture.family, []);
      state2Results.get(fixture.family).push({ fixture, res });

      console.log(`  [${fixture.family.padEnd(11)}] ${fixture.path.padEnd(28)} | Icon: (${res.icon.left.toFixed(1)}, ${res.icon.top.toFixed(1)}) | Title: (${res.title.left.toFixed(1)}, ${res.title.top.toFixed(1)}) | Subtitle: (${res.subtitle.left.toFixed(1)}, ${res.subtitle.top.toFixed(1)})`);
    }

    // Family Zero Jump Assertions
    for (const fam of ['fullwidth', 'settings-master']) {
      const items = state2Results.get(fam);
      for (const hook of ['icon', 'title', 'subtitle']) {
        const lefts = items.map((r) => r.res[hook].left);
        const tops = items.map((r) => r.res[hook].top);
        const deltaX = Math.max(...lefts) - Math.min(...lefts);
        const deltaY = Math.max(...tops) - Math.min(...tops);
        if (deltaX > 1.0 || deltaY > 1.0) {
          throw new Error(`[ZERO JUMP FAILED] State 2 Family ${fam} (${hook}): ΔX=${deltaX.toFixed(2)}px, ΔY=${deltaY.toFixed(2)}px > 1.0px`);
        }
      }
      console.log(`  └─> Family ${fam} Zero Jump: PASS (Δ <= 1.0px on all hooks)`);
    }

    auditReportData.states.state2_expanded = {
      viewport: { width: vp2.innerWidth, height: vp2.innerHeight },
      sidebarWidth: expandedWidth,
      routes: authFixtures.map(f => {
        const item = [...state2Results.values()].flat().find(r => r.fixture.path === f.path);
        return { path: f.path, family: f.family, coords: item ? item.res : null };
      })
    };

    // =========================================================================
    // STATE 3: AUTHENTICATED COLLAPSED DESKTOP (1440x900)
    // =========================================================================
    console.log('\n================ STATE 3: AUTHENTICATED COLLAPSED DESKTOP ================');
    const vp3 = await setDesktopViewport(client);
    console.log(`  [Viewport] Confirmed desktop viewport: ${vp3.innerWidth}x${vp3.innerHeight} (1440x900)`);
    // Return to app-shell route if previous route was standalone
    await client.eval(`window.location.hash = '/inventory';`);
    await sleep(600);
    const collapsedWidth = await setSidebarState('collapsed');
    console.log(`  [Sidebar] Confirmed collapsed width: ${collapsedWidth}px (<= 65px)`);

    const state3Results = new Map();
    for (const fixture of authFixtures) {
      const res = await measureRoute(fixture);
      if (!state3Results.has(fixture.family)) state3Results.set(fixture.family, []);
      state3Results.get(fixture.family).push({ fixture, res });
      console.log(`  [${fixture.family.padEnd(11)}] ${fixture.path.padEnd(28)} | Icon: (${res.icon.left.toFixed(1)}, ${res.icon.top.toFixed(1)}) | Title: (${res.title.left.toFixed(1)}, ${res.title.top.toFixed(1)}) | Subtitle: (${res.subtitle.left.toFixed(1)}, ${res.subtitle.top.toFixed(1)})`);
    }

    for (const fam of ['fullwidth', 'settings-master']) {
      const items = state3Results.get(fam);
      for (const hook of ['icon', 'title', 'subtitle']) {
        const lefts = items.map((r) => r.res[hook].left);
        const tops = items.map((r) => r.res[hook].top);
        const deltaX = Math.max(...lefts) - Math.min(...lefts);
        const deltaY = Math.max(...tops) - Math.min(...tops);
        if (deltaX > 1.0 || deltaY > 1.0) {
          throw new Error(`[ZERO JUMP FAILED] State 3 Family ${fam} (${hook}): ΔX=${deltaX.toFixed(2)}px, ΔY=${deltaY.toFixed(2)}px > 1.0px`);
        }
      }
      console.log(`  └─> Family ${fam} Zero Jump: PASS (Δ <= 1.0px on all hooks)`);
    }

    auditReportData.states.state3_collapsed = {
      viewport: { width: vp3.innerWidth, height: vp3.innerHeight },
      sidebarWidth: collapsedWidth,
      routes: authFixtures.map(f => {
        const item = [...state3Results.values()].flat().find(r => r.fixture.path === f.path);
        return { path: f.path, family: f.family, coords: item ? item.res : null };
      })
    };

    // =========================================================================
    // STATE 4: MOBILE VIEWPORT (390x844)
    // =========================================================================
    console.log('\n================ STATE 4: MOBILE VIEWPORT (390x844) ================');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await sleep(1000);

    const state4Results = new Map();
    for (const fixture of authFixtures) {
      const res = await measureRoute(fixture);
      if (!state4Results.has(fixture.family)) state4Results.set(fixture.family, []);
      state4Results.get(fixture.family).push({ fixture, res });
      console.log(`  [Mobile] ${fixture.path.padEnd(28)} | Icon: (${res.icon.left.toFixed(1)}, ${res.icon.top.toFixed(1)}) | Title: (${res.title.left.toFixed(1)}, ${res.title.top.toFixed(1)}) | Subtitle: (${res.subtitle.left.toFixed(1)}, ${res.subtitle.top.toFixed(1)})`);
    }

    // Measure Mobile Dashboard fixture
    const dashRes = await measureRoute(MOBILE_DASHBOARD_FIXTURE);
    console.log(`  [Mobile] ${MOBILE_DASHBOARD_FIXTURE.path.padEnd(28)} | Title: (${dashRes.title.left.toFixed(1)}, ${dashRes.title.top.toFixed(1)}) | Subtitle: (${dashRes.subtitle.left.toFixed(1)}, ${dashRes.subtitle.top.toFixed(1)}) | Forbidden Icon: PASS`);

    for (const fam of ['fullwidth', 'settings-master']) {
      const items = state4Results.get(fam);
      for (const hook of ['icon', 'title', 'subtitle']) {
        const lefts = items.map((r) => r.res[hook].left);
        const tops = items.map((r) => r.res[hook].top);
        const deltaX = Math.max(...lefts) - Math.min(...lefts);
        const deltaY = Math.max(...tops) - Math.min(...tops);
        if (deltaX > 1.0 || deltaY > 1.0) {
          throw new Error(`[ZERO JUMP FAILED] State 4 Family ${fam} (${hook}): ΔX=${deltaX.toFixed(2)}px, ΔY=${deltaY.toFixed(2)}px > 1.0px`);
        }
      }
      console.log(`  └─> Family ${fam} Mobile Zero Jump: PASS (Δ <= 1.0px on all hooks)`);
    }

    // Responsive Segmented Control assertions
    await client.eval(`window.location.hash = '/documents';`);
    let docNavigated = false;
    for (let w = 0; w < 30; w++) {
      await sleep(100);
      const h = await client.eval('window.location.hash');
      const t = await client.eval(`document.querySelector('[data-page-header-title]')?.textContent.trim() ?? ''`);
      if (h === '#/documents' && t === 'Phiếu giao nhận mẫu') {
        docNavigated = true;
        break;
      }
    }
    if (!docNavigated) throw new Error('[NAV FAILED] Could not navigate to /documents on mobile');

    const docSegmentedHidden = await client.eval(`
      (() => {
        const el = document.querySelector('[aria-label="Chế độ hiển thị"]');
        if (!el) return false;
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display === 'none' || rect.width === 0;
      })()
    `);
    if (!docSegmentedHidden) {
      throw new Error('[RESPONSIVE ASSERTION FAILED] Documents view toggle is visible on mobile (should be hidden under sm)');
    }
    console.log('  └─> Documents Segmented Control: HIDDEN under sm breakpoint (PASS)');

    const documentHeaderGeometry = [];
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 320, height: 720 },
    ]) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 3,
        mobile: true,
      });
      await sleep(300);

      const geometry = await client.eval(`
        (() => {
          const mobileHeader = document.querySelector('.soft-ui-mobile-header');
          const pageHeader = document.querySelector('app-page-header');
          if (!mobileHeader || !pageHeader) return null;
          const mobileRect = mobileHeader.getBoundingClientRect();
          const pageRect = pageHeader.getBoundingClientRect();
          return {
            mobileHeaderBottom: mobileRect.bottom,
            pageHeaderTop: pageRect.top,
            gap: pageRect.top - mobileRect.bottom,
            mobileHeaderPosition: getComputedStyle(mobileHeader).position,
          };
        })()
      `);

      if (!geometry) {
        throw new Error(`[MOBILE HEADER GEOMETRY FAILED] ${viewport.width}x${viewport.height}: missing mobile or page header`);
      }
      if (geometry.mobileHeaderPosition === 'fixed' || geometry.gap < -0.5) {
        throw new Error(`[MOBILE HEADER GEOMETRY FAILED] ${viewport.width}x${viewport.height}: position=${geometry.mobileHeaderPosition}, headerBottom=${geometry.mobileHeaderBottom.toFixed(1)}, pageTop=${geometry.pageHeaderTop.toFixed(1)}, gap=${geometry.gap.toFixed(1)}`);
      }

      documentHeaderGeometry.push({ viewport, ...geometry });
      console.log(`  └─> Documents Header Geometry ${viewport.width}x${viewport.height}: gap=${geometry.gap.toFixed(1)}px, position=${geometry.mobileHeaderPosition} (PASS)`);
    }

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await sleep(300);

    // Touch Target height >= 39.5px on BOTH /results and /requests with route identity check & stable item count
    const touchTargetResults = {};
    for (const routeFixture of [
      { path: '/results', expectedTitle: 'Tra cứu và quản lý kết quả mẻ chạy', expectedCount: 4 },
      { path: '/requests', expectedTitle: 'Quản lý yêu cầu', expectedCount: 2 }
    ]) {
      await client.eval(`window.location.hash = '${routeFixture.path}';`);
      let routeNavigated = false;
      for (let w = 0; w < 30; w++) {
        await sleep(100);
        const h = await client.eval('window.location.hash');
        const t = await client.eval(`document.querySelector('[data-page-header-title]')?.textContent.trim() ?? ''`);
        if (h === `#${routeFixture.path}` && t === routeFixture.expectedTitle) {
          routeNavigated = true;
          break;
        }
      }
      if (!routeNavigated) {
        throw new Error(`[NAV FAILED] Could not navigate to ${routeFixture.path} with title '${routeFixture.expectedTitle}'`);
      }
      await sleep(400);

      const touchResult = await client.eval(`
        (() => {
          const container = document.querySelector('.soft-ui-segmented');
          if (!container) return { ok: false, count: 0, minH: 0, reason: 'no-container' };

          const items = Array.from(container.querySelectorAll('.soft-ui-segmented__item')).filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (items.length === 0) return { ok: false, count: 0, minH: 0, reason: 'no-items' };
          const heights = items.map(el => el.getBoundingClientRect().height);
          const minH = Math.min(...heights);
          return { ok: minH >= 39.5, count: items.length, minH };
        })()
      `);

      if (!touchResult.ok || touchResult.count !== routeFixture.expectedCount) {
        throw new Error(`[TOUCH TARGET FAILED] ${routeFixture.path}: expected ${routeFixture.expectedCount} items with minHeight>=39.5px, got count=${touchResult.count}, minHeight=${touchResult.minH}px (reason: ${touchResult.reason || 'none'})`);
      }

      touchTargetResults[routeFixture.path] = {
        count: touchResult.count,
        minHeight: Number(touchResult.minH.toFixed(2)),
      };
      console.log(`  └─> ${routeFixture.path} Segmented Touch Target: ${touchResult.count} items, minHeight=${touchResult.minH.toFixed(1)}px >= 40px (PASS)`);
    }

    auditReportData.states.state4_mobile = {
      viewport: { width: 390, height: 844 },
      routes: authFixtures.map(f => {
        const item = [...state4Results.values()].flat().find(r => r.fixture.path === f.path);
        return { path: f.path, family: f.family, coords: item ? item.res : null };
      }),
      dashboard: dashRes,
      documentsSegmentedHidden: docSegmentedHidden,
      documentHeaderGeometry,
      touchTargets: touchTargetResults
    };

    // =========================================================================
    // STATE 5: DARK MODE MATRIX
    // =========================================================================
    console.log('\n================ STATE 5: DARK MODE MATRIX ================');
    // Restore Desktop Viewport to 1440x900
    const vp5 = await setDesktopViewport(client);
    console.log(`  [Viewport] Confirmed desktop viewport: ${vp5.innerWidth}x${vp5.innerHeight} (1440x900)`);
    await client.eval(`window.location.hash = '/inventory';`);
    await sleep(800);
    await setSidebarState('collapsed');

    // Collect fresh Light baseline on 1440x900 collapsed
    const lightBaseline = new Map();
    for (const fixture of authFixtures) {
      const res = await measureRoute(fixture);
      lightBaseline.set(fixture.path, res);
    }

    // Return to app-shell route to access header controls
    await client.eval(`window.location.hash = '/inventory';`);
    await sleep(600);

    // Toggle Dark mode via visible UI control
    const toggleDark = await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('button[aria-label*="giao diện tối"], button[aria-label*="giao diện sáng"]')).filter(b => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (btns.length > 0) {
          btns[0].click();
          return true;
        }
        return false;
      })()
    `);
    if (!toggleDark) throw new Error('[DARK TOGGLE MISSING] No visible theme toggle button found');

    let darkReady = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      await sleep(100);
      const state = await client.eval(`
        (() => {
          const toggles = Array.from(document.querySelectorAll('button[aria-label*="giao diện tối"], button[aria-label*="giao diện sáng"]'));
          const visibleToggle = toggles.find(button => {
            const rect = button.getBoundingClientRect();
            const style = window.getComputedStyle(button);
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
          });
          return {
            dark: document.documentElement.classList.contains('dark'),
            switching: document.documentElement.classList.contains('theme-switching'),
            disabled: visibleToggle ? visibleToggle.disabled : null,
            ariaPressed: visibleToggle ? visibleToggle.getAttribute('aria-pressed') : null,
          };
        })()
      `);

      darkReady = state.dark === true &&
                  state.switching === false &&
                  state.disabled === false &&
                  state.ariaPressed === 'true';
      if (darkReady) break;
    }

    if (!darkReady) {
      throw new Error('[DARK MODE FAILED] Theme did not converge to dark mode within timeout (expected html.dark, no theme-switching, toggle enabled, aria-pressed="true")');
    }

    // Measure Dark mode & compare with Light baseline
    const darkDeltas = [];
    for (const fixture of authFixtures) {
      const darkRes = await measureRoute(fixture);
      const lightRes = lightBaseline.get(fixture.path);

      const routeDelta = { path: fixture.path, hooks: {} };
      for (const hook of fixture.requiredHooks) {
        const diffX = Math.abs(darkRes[hook].left - lightRes[hook].left);
        const diffY = Math.abs(darkRes[hook].top - lightRes[hook].top);
        if (diffX > 1.0 || diffY > 1.0) {
          throw new Error(`[DARK DELTA FAILED] ${fixture.path} (${hook}): Dark vs Light ΔX=${diffX.toFixed(2)}px, ΔY=${diffY.toFixed(2)}px > 1.0px`);
        }
        routeDelta.hooks[hook] = { diffX: Number(diffX.toFixed(2)), diffY: Number(diffY.toFixed(2)) };
      }
      darkDeltas.push(routeDelta);
      console.log(`  [Dark] ${fixture.path.padEnd(28)} | Δ vs Light <= 1.0px (PASS)`);
    }

    // Return to app-shell to toggle back to Light mode
    await client.eval(`window.location.hash = '/inventory';`);
    await sleep(600);

    // Toggle back to Light mode
    await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('button[aria-label*="giao diện tối"], button[aria-label*="giao diện sáng"]')).filter(b => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (btns.length > 0) btns[0].click();
      })()
    `);

    let lightReady = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      await sleep(100);
      const state = await client.eval(`
        (() => {
          const toggles = Array.from(document.querySelectorAll('button[aria-label*="giao diện tối"], button[aria-label*="giao diện sáng"]'));
          const visibleToggle = toggles.find(button => {
            const rect = button.getBoundingClientRect();
            const style = window.getComputedStyle(button);
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
          });
          return {
            dark: document.documentElement.classList.contains('dark'),
            switching: document.documentElement.classList.contains('theme-switching'),
            disabled: visibleToggle ? visibleToggle.disabled : null,
            ariaPressed: visibleToggle ? visibleToggle.getAttribute('aria-pressed') : null,
          };
        })()
      `);

      lightReady = state.dark === false &&
                   state.switching === false &&
                   state.disabled === false &&
                   state.ariaPressed === 'false';
      if (lightReady) break;
    }

    if (!lightReady) {
      throw new Error('[LIGHT MODE CLEANUP FAILED] Theme did not converge back to light mode (expected no html.dark, no theme-switching, toggle enabled, aria-pressed="false")');
    }

    auditReportData.states.state5_dark = {
      viewport: { width: vp5.innerWidth, height: vp5.innerHeight },
      routes: darkDeltas
    };

    // =========================================================================
    // STATE 6: DAILY CHECKLIST PRINT PREVIEW VERIFICATION
    // =========================================================================
    console.log('\n================ STATE 6: DAILY CHECKLIST PRINT VERIFICATION ================');
    const vp6 = await setDesktopViewport(client);
    console.log(`  [Viewport] Confirmed desktop viewport: ${vp6.innerWidth}x${vp6.innerHeight} (1440x900)`);
    await client.eval(`window.location.hash = '/daily-checklist';`);
    await sleep(2000);

    // Validate UI_AUDIT_CHECKLIST_DATE format if provided
    const candidateDates = [];
    if (process.env.UI_AUDIT_CHECKLIST_DATE) {
      const envDate = process.env.UI_AUDIT_CHECKLIST_DATE.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(envDate)) {
        throw new Error(`UI_AUDIT_CHECKLIST_DATE must be in YYYY-MM-DD format, got: '${envDate}'`);
      }
      candidateDates.push(envDate);
    }

    // Build candidates using local calendar
    const today = new Date();
    for (let d = 0; d <= 7; d++) {
      const cand = new Date(today);
      cand.setDate(today.getDate() - d);
      const iso = formatLocalDate(cand);
      if (!candidateDates.includes(iso)) candidateDates.push(iso);
    }

    let selectedPrintDate = null;
    for (const candidateDate of candidateDates) {
      const status = await client.eval(`
        (async () => {
          const dateInput = document.querySelector('input[type="date"], input[aria-label="Chọn ngày theo dõi"]');
          if (!dateInput) return { ok: false, reason: 'no-input' };

          const expectedInputValue = dateInput.type === 'date'
            ? '${candidateDate}'
            : '${candidateDate}'.split('-').reverse().join('/');
          dateInput.value = expectedInputValue;
          dateInput.dispatchEvent(new Event('input', { bubbles: true }));
          if (dateInput.type === 'date') {
            dateInput.dispatchEvent(new Event('change', { bubbles: true }));
          } else {
            dateInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
          }

          // 1. Wait until input reflects candidateDate
          let inputReflected = false;
          for (let i = 0; i < 20; i++) {
            if (dateInput.value === expectedInputValue) {
              inputReflected = true;
              break;
            }
            await new Promise(r => setTimeout(r, 50));
          }
          if (!inputReflected) return { ok: false, reason: 'input-value-not-reflected' };

          // 2. Wait until [data-daily-checklist-loading] and spinner disappear
          await new Promise(r => setTimeout(r, 200));
          for (let i = 0; i < 30; i++) {
            const loading = document.querySelector('[data-daily-checklist-loading], .fa-circle-notch.fa-spin');
            if (!loading) break;
            await new Promise(r => setTimeout(r, 150));
          }
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          // 3. Fail immediately on data error
          const errorEl = document.querySelector('[data-daily-checklist-error]');
          if (errorEl) {
            return { ok: false, hasError: true, errorText: errorEl.textContent.trim() };
          }

          const batchCount = document.querySelectorAll('[data-daily-batch-card], .cl-batch-card').length;
          const printBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('In bảng') || b.getAttribute('aria-label') === 'In bảng đang xem');

          return {
            ok: true,
            hasError: false,
            batchCount,
            canPrint: !!printBtn && !printBtn.disabled
          };
        })()
      `);

      if (status.hasError) {
        throw new Error(`[CHECKLIST LOAD FAILED] ${candidateDate}: data error visible: ${status.errorText}`);
      }

      if (status.ok && status.batchCount > 0 && status.canPrint) {
        selectedPrintDate = candidateDate;
        console.log(`  └─> Found printable batches for date: ${candidateDate} (${status.batchCount} batches)`);
        break;
      }
    }

    if (!selectedPrintDate) {
      throw new Error(`Daily Checklist print prerequisite failed: no printable batch was found for dates ${candidateDates.join(', ')}. Set UI_AUDIT_CHECKLIST_DATE to a known seeded date.`);
    }

    // Stub window.print to track invocation
    await client.eval(`
      window.__printCallCount = 0;
      window.print = () => { window.__printCallCount++; };
    `);

    // Click "In bảng" to open print settings modal
    const openedModal = await client.eval(`
      (() => {
        const printBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('In bảng') || b.getAttribute('aria-label') === 'In bảng đang xem');
        if (!printBtn) return false;
        printBtn.click();
        return true;
      })()
    `);
    if (!openedModal) throw new Error('[PRINT MODAL FAILED] Could not click In bảng button');
    await sleep(400);

    // Open the shared A4 preview from the checklist print settings.
    const openedPreview = await client.eval(`
      (() => {
        const modal = document.querySelector('[data-testid="daily-print-settings"]')?.closest('app-modal-shell');
        const button = Array.from(modal?.querySelectorAll('button') || []).find(b => b.textContent.trim() === 'Xem trước');
        if (!button || button.disabled) return false;
        button.click();
        return true;
      })()
    `);
    if (!openedPreview) throw new Error('[PRINT PREVIEW FAILED] Could not click Xem trước in print settings');

    let previewVerification;
    for (let i = 0; i < 100; i++) {
      previewVerification = await client.eval(`
        (() => {
          const preview = document.querySelector('app-a4-document-preview');
          const root = preview?.querySelector('.a4-html-root');
          const button = preview?.querySelector('.print-primary button');
          const status = preview?.querySelector('[role="status"]')?.textContent.trim();
          return { ready: status === 'Bản in đã sẵn sàng' && !!root && !!button && !button.disabled,
            failed: status === 'Bản in chưa sẵn sàng', pageCount: root?.querySelectorAll('.print-page').length || 0 };
        })()
      `);
      if (previewVerification.ready || previewVerification.failed) break;
      await sleep(200);
    }
    if (!previewVerification?.ready || !previewVerification.pageCount) {
      throw new Error(`[PRINT PREVIEW FAILED] A4 preview not ready: ${JSON.stringify(previewVerification)}`);
    }

    const prepared = await client.eval(`
      (() => {
        const root = document.querySelector('app-a4-document-preview .a4-html-root');
        const pages = Array.from(root.querySelectorAll('.print-page'));
        const orientation = root.classList.contains('a4-landscape') ? 'landscape' : root.classList.contains('a4-portrait') ? 'portrait' : null;
        const groups = root.querySelectorAll('.cl-print-assignment-row, .cl-print-compact-group');
        const sourceSelector = root.querySelector('.cl-print-table') ? '.cl-print-list-layout .cl-print-assignment-row' : '.cl-print-compact-layout .cl-print-compact-group';
        const sourceCount = document.querySelector('.cl-print-document')?.querySelectorAll(sourceSelector).length || 0;
        const pageStructureValid = pages.every((page, index) =>
          !!page.querySelector('.a4-html-header') && !!page.querySelector('.a4-html-body') &&
          page.querySelector('.a4-html-footer')?.lastElementChild?.textContent === 'Trang ' + (index + 1) + '/' + pages.length);
        window.__auditPreparedPages = pages.map(page => page.innerHTML);
        window.__auditOriginalPrintNodes = Array.from(document.querySelector('#print-container').childNodes);
        window.__auditOriginalPrintStyles = Array.from(document.head.querySelectorAll('style'));
        if (buttonDisabled()) return { orientation, groupCount: groups.length, sourceCount, pageStructureValid, clicked: false };
        function buttonDisabled() { return document.querySelector('app-a4-document-preview .print-primary button')?.disabled !== false; }
        document.querySelector('app-a4-document-preview .print-primary button').click();
        return { orientation, groupCount: groups.length, sourceCount, pageStructureValid, clicked: true };
      })()
    `);
    if (!prepared.orientation || !prepared.groupCount || prepared.groupCount !== prepared.sourceCount || !prepared.pageStructureValid || !prepared.clicked) {
      throw new Error(`[PRINT PREVIEW ASSERTION FAILED] ${JSON.stringify(prepared)}`);
    }

    let printStarted = false;
    for (let i = 0; i < 100; i++) {
      printStarted = await client.eval(`window.__printCallCount === 1 && document.body.classList.contains('lims-slip-printing') && !!document.querySelector('#print-container .a4-html-root .print-page')`);
      if (printStarted) break;
      await sleep(200);
    }
    if (!printStarted) throw new Error('[PRINT INVOCATION FAILED] Prepared A4 content did not reach window.print');

    // Emulate print media while the stubbed print session is active.
    await client.send('Emulation.setEmulatedMedia', { media: 'print' });
    await sleep(400);

    const printVerification = await client.eval(`
      (() => {
        const container = document.querySelector('#print-container');
        const root = container?.querySelector('.a4-html-root');
        const pages = Array.from(root?.querySelectorAll('.print-page') || []);
        const landscape = root?.classList.contains('a4-landscape');
        const orientation = landscape ? 'landscape' : 'portrait';
        const expectedWidth = (landscape ? 297 : 210) * 96 / 25.4;
        const expectedHeight = (landscape ? 210 : 297) * 96 / 25.4;
        const addedStyles = Array.from(document.head.querySelectorAll('style')).filter(style => !window.__auditOriginalPrintStyles.includes(style));
        const orientStyle = addedStyles.find(style => style.textContent.includes('@page { size:A4 ' + orientation + '; margin:0; }') && style.textContent.includes('width:' + (landscape ? 297 : 210) + 'mm'));
        window.__auditOrientationStyle = orientStyle;
        const pageChecks = pages.map((page, index) => {
          const body = page.querySelector('.a4-html-body');
          const rect = page.getBoundingClientRect();
          const bodyFits = !!body && body.scrollWidth <= body.clientWidth + 1 && body.scrollHeight <= body.clientHeight + 1;
          return { width: rect.width, height: rect.height,
            dimensionsFit: Math.abs(rect.width - expectedWidth) <= 1 && Math.abs(rect.height - expectedHeight) <= 1,
            pageFits: page.scrollWidth <= page.clientWidth + 1 && page.scrollHeight <= page.clientHeight + 1,
            bodyFits, matchesPreview: page.innerHTML === window.__auditPreparedPages[index],
            visible: getComputedStyle(page).display !== 'none' && getComputedStyle(page).visibility === 'visible',
            pageBreak: getComputedStyle(page).breakAfter };
        });
        const docScrollW = document.documentElement.scrollWidth;
        const docClientW = document.documentElement.clientWidth;
        const printScrollW = container?.scrollWidth || 0;
        const printClientW = container?.clientWidth || 0;
        return {
          bodyPrinting: document.body.classList.contains('lims-slip-printing'),
          screenHidden: getComputedStyle(document.querySelector('app-root')).display === 'none',
          printVisible: !!root && getComputedStyle(container).display !== 'none' && container.getBoundingClientRect().width > 0,
          hasOrientStyle: !!orientStyle, orientation, callCount: window.__printCallCount,
          pageCount: pages.length, pageChecks,
          documentFits: docScrollW <= docClientW + 1,
          printRootFits: printClientW > 0 && printScrollW <= printClientW + 1 && Math.abs(printClientW - expectedWidth) <= 1,
          docScrollW, docClientW, printScrollW, printClientW
        };
      })()
    `);

    const pagesValid = printVerification.pageChecks.every((page, index) => page.dimensionsFit && page.pageFits && page.bodyFits && page.matchesPreview && page.visible && page.pageBreak === (index === printVerification.pageCount - 1 ? 'auto' : 'page'));
    if (!printVerification.bodyPrinting || !printVerification.screenHidden || !printVerification.printVisible || !printVerification.hasOrientStyle || printVerification.callCount !== 1 || printVerification.orientation !== prepared.orientation || printVerification.pageCount !== previewVerification.pageCount || !pagesValid) {
      throw new Error(`[PRINT ASSERTION FAILED] Prepared A4 print state invalid: ${JSON.stringify(printVerification)}`);
    }
    if (!printVerification.documentFits || !printVerification.printRootFits) {
      throw new Error(`[PRINT OVERFLOW FAILED] ${JSON.stringify(printVerification)}`);
    }
    console.log(`  └─> Shared A4 preview and print: ${printVerification.pageCount} pages (${printVerification.orientation}), ${prepared.groupCount} groups, identical prepared pages, no overflow (PASS)`);

    // Assert cleanup restores the pre-print DOM before returning to screen media.
    await client.eval(`window.dispatchEvent(new Event('afterprint'));`);
    await sleep(400);
    const cleanupVerification = await client.eval(`
      (() => {
        const current = Array.from(document.querySelector('#print-container').childNodes);
        return {
          bodyNotPrinting: !document.body.classList.contains('lims-slip-printing'),
          containerRestored: current.length === window.__auditOriginalPrintNodes.length && current.every((node, index) => node === window.__auditOriginalPrintNodes[index]),
          noOrientStyle: !!window.__auditOrientationStyle && !window.__auditOrientationStyle.isConnected,
          previewReady: document.querySelector('app-a4-document-preview .print-primary button')?.disabled === false
        };
      })()
    `);
    if (!Object.values(cleanupVerification).every(Boolean)) {
      throw new Error(`[PRINT CLEANUP FAILED] ${JSON.stringify(cleanupVerification)}`);
    }
    await client.send('Emulation.setEmulatedMedia', { media: 'screen' });
    await sleep(250);
    const closedPreview = await client.eval(`
      (() => {
        const close = document.querySelector('app-a4-document-preview button[aria-label="Đóng"]');
        if (!close || close.disabled) return false;
        close.click();
        return true;
      })()
    `);
    await sleep(250);
    if (!closedPreview || await client.eval(`!!document.querySelector('app-a4-document-preview')`)) throw new Error('[PRINT CLEANUP FAILED] Preview could not be closed');
    console.log('  └─> Afterprint cleanup: body class removed, container restored, orientation style removed, preview closed (PASS)');

    auditReportData.states.state6_print = {
      viewport: { width: vp6.innerWidth, height: vp6.innerHeight },
      selectedPrintDate,
      callCount: printVerification.callCount,
      pageCount: printVerification.pageCount,
      orientation: printVerification.orientation,
      overflow: {
        docScrollWidth: printVerification.docScrollW,
        docClientWidth: printVerification.docClientW,
        printScrollWidth: printVerification.printScrollW,
        printClientWidth: printVerification.printClientW
      }
    };

    // =========================================================================
    // STATE 7: SOP EDITOR RESPONSIVE MASTER-DETAIL LAYOUT
    // =========================================================================
    console.log('\n================ STATE 7: SOP EDITOR RESPONSIVE LAYOUT ================');
    // The print verification intentionally mutates body classes and print-only DOM.
    // Re-enter the SPA through a clean document navigation before measuring a
    // different responsive route so no post-print geometry can leak into state 7.
    await client.send('Page.navigate', { url: `${baseUrl}/#/editor` });
    let editorDocumentReady = false;
    for (let i = 0; i < 120; i++) {
      await sleep(200);
      editorDocumentReady = await client.eval(`
        window.location.hash === '#/editor' &&
        !!document.querySelector('app-shell') &&
        document.querySelector('.app-content-scroll')?.getBoundingClientRect().width > 1
      `);
      if (editorDocumentReady) break;
    }
    if (!editorDocumentReady) {
      const editorReadyDiagnostics = await client.eval(`(() => {
        const appContent = document.querySelector('.app-content-scroll');
        const rect = appContent?.getBoundingClientRect();
        return {
          hash: window.location.hash,
          hasAppShell: !!document.querySelector('app-shell'),
          hasLogin: !!document.querySelector('app-login, [data-login], form[autocomplete="on"]'),
          appContent: rect ? {
            width: rect.width,
            height: rect.height,
            display: getComputedStyle(appContent).display,
            visibility: getComputedStyle(appContent).visibility,
          } : null,
          pageTitle: document.querySelector('h1, [data-page-title], .page-title')?.textContent?.trim() || '',
        };
      })()`);
      throw new Error(`[SOP EDITOR RESPONSIVE FAILED] Clean post-print editor document did not become measurable: ${JSON.stringify(editorReadyDiagnostics)}`);
    }

    const editorViewports = [
      { label: '320x720', width: 320, height: 720, mobile: true },
      { label: '390x844', width: 390, height: 844, mobile: true },
      { label: '768x1024', width: 768, height: 1024, mobile: true },
      { label: '844x390-landscape', width: 844, height: 390, mobile: true },
      { label: '1280x800-desktop', width: 1280, height: 800, mobile: false },
    ];
    const editorChecks = [];

    for (const viewport of editorViewports) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.mobile ? 2 : 1,
        mobile: viewport.mobile,
      });
      await sleep(300);
      await client.eval(`window.location.hash = '/editor';`);

      let editorReady = false;
      for (let i = 0; i < 35; i++) {
        await sleep(120);
        editorReady = await client.eval(`
          (() => {
            const visible = (selector) => Array.from(document.querySelectorAll(selector)).some(el => {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
            });
            return window.location.hash === '#/editor' &&
              visible('[data-sop-editor-layout]') &&
              visible('[data-sop-editor-form-panel]') &&
              visible('[data-sop-editor-preview]');
          })()
        `);
        if (editorReady) break;
      }
      if (!editorReady) {
        const diagnostics = await client.eval(`
          (() => {
            const rect = (el) => {
              if (!el) return null;
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return {
                tag: el.tagName.toLowerCase(),
                display: s.display,
                visibility: s.visibility,
                width: Number(r.width.toFixed(1)),
                height: Number(r.height.toFixed(1)),
                left: Number(r.left.toFixed(1)),
                top: Number(r.top.toFixed(1)),
              };
            };
            return {
              hash: location.hash,
              title: document.querySelector('[data-page-header-title]')?.textContent?.trim() || '',
              appContent: rect(document.querySelector('.app-content-scroll')),
              host: rect(document.querySelector('app-sop-editor')),
              root: rect(document.querySelector('app-sop-editor > div')),
              layout: rect(document.querySelector('[data-sop-editor-layout]')),
              form: rect(document.querySelector('[data-sop-editor-form-panel]')),
              preview: rect(document.querySelector('[data-sop-editor-preview]')),
            };
          })()
        `);
        throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: editor layout hooks not ready; diagnostics=${JSON.stringify(diagnostics)}`);
      }

      await client.eval(`(async () => {
        const owner = document.querySelector('.app-content-scroll');
        if (owner) owner.scrollTop = 0;
        window.scrollTo(0, 0);
        if (document.fonts) await document.fonts.ready;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      await sleep(180);

      const metrics = await client.eval(`
        (() => {
          const pickVisible = (selector) => Array.from(document.querySelectorAll(selector)).find(el => {
            const style = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
          });
          const layout = pickVisible('[data-sop-editor-layout]');
          const form = pickVisible('[data-sop-editor-form-panel]');
          const preview = pickVisible('[data-sop-editor-preview]');
          const lr = layout.getBoundingClientRect();
          const fr = form.getBoundingClientRect();
          const pr = preview.getBoundingClientRect();
          const owner = document.querySelector('.app-content-scroll');
          const ownerRect = owner?.getBoundingClientRect();
          const overflowers = Array.from(document.querySelectorAll('body *')).filter(el => {
            const style = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1 &&
              (rect.left < -2 || rect.right > document.documentElement.clientWidth + 2);
          }).slice(0, 8).map(el => {
            const rect = el.getBoundingClientRect();
            return {
              tag: el.tagName.toLowerCase(),
              cls: String(el.className || '').slice(0, 160),
              text: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
              left: Number(rect.left.toFixed(1)),
              right: Number(rect.right.toFixed(1)),
              width: Number(rect.width.toFixed(1)),
            };
          });
          return {
            flexDirection: getComputedStyle(layout).flexDirection,
            layout: { left: lr.left, right: lr.right, width: lr.width, height: lr.height },
            form: { left: fr.left, right: fr.right, width: fr.width, height: fr.height },
            preview: { left: pr.left, right: pr.right, width: pr.width, height: pr.height },
            docScrollWidth: document.documentElement.scrollWidth,
            docClientWidth: document.documentElement.clientWidth,
            owner: owner ? {
              left: ownerRect.left,
              right: ownerRect.right,
              width: ownerRect.width,
              scrollWidth: owner.scrollWidth,
              clientWidth: owner.clientWidth,
            } : null,
            overflowers,
          };
        })()
      `);

      const shouldStack = viewport.width < 1024;
      if (metrics.docScrollWidth > metrics.docClientWidth + 1) {
        throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: document overflow ${metrics.docScrollWidth}px > ${metrics.docClientWidth}px; offenders=${JSON.stringify(metrics.overflowers)}`);
      }
      if (shouldStack) {
        if (metrics.flexDirection !== 'column') {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: expected stacked column layout, got ${metrics.flexDirection}`);
        }
        if (metrics.form.width < metrics.layout.width - 2 || metrics.preview.width < metrics.layout.width - 2) {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: stacked panels do not fill workspace width`);
        }
        const maxPreviewHeight = viewport.height * 0.32 + 2;
        if (metrics.preview.height > maxPreviewHeight) {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: preview height ${metrics.preview.height.toFixed(1)}px exceeds 32dvh bound`);
        }
      } else {
        if (metrics.flexDirection !== 'row') {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: expected desktop row layout, got ${metrics.flexDirection}`);
        }
        if (metrics.preview.width < 382 || metrics.preview.width > 386) {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: desktop preview width ${metrics.preview.width.toFixed(1)}px is outside 384px target`);
        }
        if (metrics.form.width < 320) {
          throw new Error(`[SOP EDITOR RESPONSIVE FAILED] ${viewport.label}: editor form width ${metrics.form.width.toFixed(1)}px is too narrow`);
        }
      }

      editorChecks.push({ viewport: viewport.label, ...metrics });
      console.log(`  [Editor] ${viewport.label.padEnd(18)} | ${metrics.flexDirection.padEnd(6)} | form=${metrics.form.width.toFixed(1)}px | preview=${metrics.preview.width.toFixed(1)}x${metrics.preview.height.toFixed(1)}px | PASS`);
    }

    auditReportData.states.state7_sop_editor_responsive = { checks: editorChecks };
    console.log('  └─> SOP Editor master-detail responsive layout: PASS');

    const firestoreReads = await client.eval(`window.__limsFirestoreReads?.snapshot?.() ?? null`);
    auditReportData.firestoreReads = firestoreReads;
    auditReportData.backend.productionRequestsAttempted = blockedProductionRequests.length;
    if (blockedProductionRequests.length > 0 && !backendPolicy.allowProduction) {
      throw new Error(
        `[PRODUCTION BACKEND BLOCKED] Blocked ${blockedProductionRequests.length} forbidden production Firebase request(s): ${blockedProductionRequests.slice(0, 3).join(', ')}`
      );
    }

    // Save structured audit report to artifacts directory with passing status & freshness timestamp
    auditReportData.status = 'passed';
    auditReportData.timestamp = new Date().toISOString();
    writeAuditReport(DEFAULT_REPORT_PATH, auditReportData);
    console.log(`\n[Artifacts] Structured audit report saved to ${DEFAULT_REPORT_PATH}`);

    console.log('\n========================================================================');
    console.log('🎉 ALL 7 ZERO JUMP & ACCEPTANCE MATRIX STATES PASSED WITH ZERO REGRESSION!');
    console.log('========================================================================\n');

  } catch (err) {
    auditReportData.status = 'failed';
    auditReportData.reason = err?.message || String(err);
    auditReportData.backend.productionRequestsAttempted = blockedProductionRequests.length;
    auditReportData.timestamp = new Date().toISOString();
    writeAuditReport(DEFAULT_REPORT_PATH, auditReportData);
    console.error('\n❌ ZERO JUMP AUDIT FAILED:');
    console.error(err.message || err);
    if (recentConsoleErrors.length > 0) {
      console.error('[Browser Console Tail]\n  ' + recentConsoleErrors.join('\n  '));
    }
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    if (client) client.close();
    await cleanup();
  }
}

if (require.main === module) run();

module.exports = {
  PRODUCTION_FIREBASE_PROJECT_ID,
  EMULATOR_PROJECT_ID,
  REQUIRED_AUDIT_STATES,
  DEFAULT_REPORT_PATH,
  isEnvFlagEnabled,
  parseEnvCredentials,
  loadCredentials,
  resolveAuditBackendPolicy,
  validateAuditRuntimeBackend,
  isForbiddenFirebaseRequestUrl,
  resolveChromeBinary,
  resolveDistBrowserDir,
  computeBuildFingerprint,
  startStaticDistServer,
  writeAuditReport,
  buildEmulatorSpawnOptions,
  buildChromeSpawnOptions,
  closeStreamSafely,
  isProcessAlive,
  isProcessGroupAlive,
  collectHubEmulatorPids,
  waitForProcessTargetsExit,
  terminateProcessTree,
};
