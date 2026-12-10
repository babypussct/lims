import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { ensureStylesheet, ensureUniverStyles } from './external-script-loader';

const source = readFileSync(resolve(process.cwd(), 'src/app/shared/utils/external-script-loader.ts'), 'utf8');
const loader = readFileSync(resolve(process.cwd(), 'src/app/shared/utils/qr-code.ts'), 'utf8');

test('QR rendering is bundled from npm and does not inject a CDN script', () => {
  assert.match(loader, /import\('qrcode'\)/);
  assert.match(source, /await loadQrCode\(\)/);
  assert.match(source, /QRCode\.toCanvas/);
  assert.doesNotMatch(source, /cdnjs|createElement\('script'\)|appendChild\(script\)/);
});

test('lazy stylesheet loader deduplicates links, loads univer-sheets.css once, and cleans up failed tags', async () => {
  const originalDocument = globalThis.document;
  const links: any[] = [];
  const createFakeLink = () => {
    const listeners = new Map<string, Set<() => void>>();
    const el: any = {
      tagName: 'LINK',
      id: '',
      rel: '',
      _href: '',
      sheet: null,
      get href() { return this._href; },
      set href(v: string) { this._href = new URL(v, 'https://nafiqpm6.vercel.app/').href; },
      addEventListener(type: string, fn: () => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type: string) {
        if (type === 'load') el.sheet = {};
        for (const fn of [...(listeners.get(type) || [])]) {
          listeners.get(type)?.delete(fn);
          fn();
        }
      },
      remove() {
        const index = links.indexOf(el);
        if (index >= 0) links.splice(index, 1);
      },
    };
    return el;
  };

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      baseURI: 'https://nafiqpm6.vercel.app/',
      head: { appendChild: (el: any) => { links.push(el); } },
      getElementById: (id: string) => links.find(l => l.id === id) || null,
      querySelectorAll: () => links.filter(l => l.rel === 'stylesheet'),
      createElement: (tag: string) => {
        assert.equal(tag, 'link');
        return createFakeLink();
      },
    },
  });

  try {
    // 1. Failed load rejects and removes broken link so next attempt can recover
    const failPromise = ensureStylesheet('retry-test.css', 'retry-css');
    assert.equal(links.length, 1);
    links[0].dispatch('error');
    await assert.rejects(failPromise, /retry-test\.css/);
    assert.equal(links.length, 0);

    // 2. Concurrent calls reuse the single pending link and resolve cleanly
    const p1 = ensureUniverStyles();
    const p2 = ensureUniverStyles();
    assert.equal(links.length, 1);
    assert.equal(links[0].id, 'univer-sheets-css');
    assert.equal(links[0].href, 'https://nafiqpm6.vercel.app/univer-sheets.css');
    links[0].dispatch('load');
    await Promise.all([p1, p2]);

    // 3. Subsequent calls short-circuit once stylesheet is loaded
    await ensureUniverStyles();
    assert.equal(links.length, 1);
  } finally {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: originalDocument,
    });
  }
});
