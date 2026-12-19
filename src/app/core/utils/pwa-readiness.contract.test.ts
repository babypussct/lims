import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../../../', import.meta.url);

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, root), 'utf8');
}

test('web app manifest matches the hash-routed installed PWA contract', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
    id?: string;
    lang?: string;
    display?: string;
    scope?: string;
    start_url?: string;
    theme_color?: string;
    background_color?: string;
    shortcuts?: { url?: string }[];
    icons?: { sizes?: string; purpose?: string }[];
  };

  assert.equal(manifest.id, '/');
  assert.equal(manifest.lang, 'vi');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.start_url, '/#/');
  assert.equal(manifest.theme_color, '#f8f9fa');
  assert.equal(manifest.background_color, '#f8f9fa');
  assert.ok(manifest.shortcuts?.length, 'installed app should expose shortcuts');
  for (const shortcut of manifest.shortcuts || []) {
    assert.match(shortcut.url || '', /^\/#\//, 'manifest shortcuts must launch through HashLocationStrategy');
  }
  assert.ok(manifest.icons?.some(icon => icon.sizes === '192x192' && /\bany\b/.test(icon.purpose || '')));
  assert.ok(manifest.icons?.some(icon => icon.sizes === '512x512' && /\bmaskable\b/.test(icon.purpose || '')));
});

test('document metadata and manifest use a consistent light PWA theme color', () => {
  const index = read('src/index.html');
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as { theme_color?: string };
  const themeMatch = index.match(/<meta name="theme-color" content="([^"]+)">/);

  assert.ok(themeMatch, 'index.html must declare theme-color');
  assert.equal(themeMatch[1], manifest.theme_color);
  assert.match(index, /viewport-fit=cover/);
  assert.match(index, /apple-mobile-web-app-capable" content="yes"/);
});

test('install UI detects standalone mode and handles the native install lifecycle', () => {
  const source = read('src/app/shared/components/pwa-install-prompt.component.ts');

  assert.match(source, /display-mode: standalone/);
  assert.match(source, /navigator as any\)\.standalone === true/);
  assert.match(source, /window:beforeinstallprompt/);
  assert.match(source, /e\.preventDefault\(\)/);
  assert.match(source, /window:appinstalled/);
  assert.match(source, /this\.isStandalone\.set\(true\)/);
});

test('push notification cold launches convert internal routes to PWA hash URLs', () => {
  const worker = read('public/firebase-messaging-sw.js');
  const api = read('api/notifications.ts');

  assert.match(worker, /function pwaLaunchUrl\(actionUrl\)/);
  assert.match(worker, /clients\.openWindow\(pwaLaunchUrl\(actionUrl\)\)/);
  assert.match(api, /fcmOptions:\s*\{\s*link:\s*pwaLaunchUrl\(input\.actionUrl\)\s*\}/);
});

test('messaging worker imports only self-hosted Firebase runtime assets', () => {
  const worker = read('public/firebase-messaging-sw.js');
  const angular = read('angular.json');

  assert.match(worker, /importScripts\('\.\/vendor\/firebase\/firebase-app-compat\.js'\)/);
  assert.match(worker, /importScripts\('\.\/vendor\/firebase\/firebase-messaging-compat\.js'\)/);
  assert.doesNotMatch(worker, /gstatic\.com|https:\/\//);
  assert.match(angular, /"glob": "firebase-app-compat\.js"/);
  assert.match(angular, /"glob": "firebase-messaging-compat\.js"/);
});

test('preflight behavior is externalized so CSP can reject inline JavaScript', () => {
  const index = read('src/index.html');
  const preflight = read('public/app-preflight.js');

  assert.match(index, /<script src="app-preflight\.js"><\/script>/);
  assert.doesNotMatch(index, /<script>([\s\S]*?)<\/script>/);
  assert.match(preflight, /legacy_google_redirect/);
  assert.match(preflight, /localStorage\.getItem\('darkMode'\)/);
});

test('offline policy intentionally caches the application shell but not mutable backend data', () => {
  const config = JSON.parse(read('ngsw-config.json')) as {
    assetGroups?: { name?: string; installMode?: string }[];
    dataGroups?: unknown[];
  };
  const appShell = config.assetGroups?.find(group => group.name === 'app-shell');
  const featureChunks = config.assetGroups?.find(group => group.name === 'feature-chunks');

  assert.equal(appShell?.installMode, 'prefetch');
  assert.equal(featureChunks?.installMode, 'lazy');
  assert.ok(!config.dataGroups || config.dataGroups.length === 0,
    'transactional LIMS backend data must remain online-first instead of being silently cached');
});

test('Firebase Auth script uses browser loading before Angular fetch interception', () => {
  const worker = read('public/firebase-messaging-sw.js');
  const handlers: ((event: any) => void)[] = [];
  runInNewContext(worker.split("importScripts('./ngsw-worker.js')")[0], {
    URL, self: { addEventListener(type: string, fn: (event: any) => void) {
      if (type === 'fetch') handlers.push(fn);
    } }
  });
  assert.equal(handlers.length, 1);
  function direct(url: string, destination = 'script', method = 'GET') {
    let stopped = false;
    handlers[0]({ request: { url, destination, method }, stopImmediatePropagation() { stopped = true; } });
    return stopped;
  }
  const script = 'https://apis.google.com/js/api.js?onload=__iframefcb544530';
  assert.equal(direct(script), true);
  assert.equal(direct(script, 'document'), false);
  assert.equal(direct(script, 'script', 'POST'), false);
  assert.equal(direct(script.replace('google.com', 'google.com.example.org')), false);
  assert.equal(direct(script.replace('api.js', 'other.js')), false);
  assert.equal(direct('https://nafiqpm6.vercel.app/main.js'), false);
});

test('same-origin /api/* navigations and OAuth callbacks bypass Angular Service Worker interception', () => {
  const worker = read('public/firebase-messaging-sw.js');
  const handlers: ((event: any) => void)[] = [];
  runInNewContext(worker.split("importScripts('./ngsw-worker.js')")[0], {
    URL,
    self: {
      location: { origin: 'https://nafiqpm6.vercel.app' },
      addEventListener(type: string, fn: (event: any) => void) {
        if (type === 'fetch') handlers.push(fn);
      },
    },
  });
  assert.equal(handlers.length, 1);
  function bypassed(url: string, destination = 'document', method = 'GET') {
    let stopped = false;
    handlers[0]({ request: { url, destination, method }, stopImmediatePropagation() { stopped = true; } });
    return stopped;
  }
  assert.equal(bypassed('https://nafiqpm6.vercel.app/api/oauth/google/callback?state=abc&code=123', 'document', 'GET'), true);
  assert.equal(bypassed('https://nafiqpm6.vercel.app/api/qc-spike/status', '', 'GET'), true);
  assert.equal(bypassed('https://nafiqpm6.vercel.app/api/oauth/google/qc-spike-start', '', 'POST'), true);
  assert.equal(bypassed('https://nafiqpm6.vercel.app/', 'document', 'GET'), false);
  assert.equal(bypassed('https://other.example/api/oauth/google/callback', 'document', 'GET'), false);

  const ngsw = JSON.parse(read('ngsw-config.json')) as { navigationUrls?: string[] };
  assert.ok(Array.isArray(ngsw.navigationUrls) && ngsw.navigationUrls.includes('!/api/**'),
    'ngsw-config.json must exclude /api/** from SPA navigation fallback');
});
