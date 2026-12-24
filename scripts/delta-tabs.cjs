// Exercise the actual adapter against two Chrome tabs on the same isolated origin.
const { chromium } = require('playwright-core');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');

async function main() {
  const code = buildSync({
    entryPoints: ['src/app/core/services/delta-indexeddb.ts'],
    bundle: true, format: 'iife', globalName: 'adapter', write: false,
  }).outputFiles[0].text;
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const ctx = await browser.newContext();
    await ctx.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<main></main>' }));
    async function tab() {
      const page = await ctx.newPage();
      await page.goto('http://127.0.0.1:4179/');
      await page.addScriptTag({ content: code });
      await page.evaluate(() => { window.store = adapter.DeltaIndexedDbStorage.getInstance(); });
      return page;
    }
    const [a,b] = await Promise.all([tab(),tab()]);
    const key = 'inventory__ds3__user1';
    const write = (page, cursor) => page.evaluate(([k,c]) => store.set(k,[{id:c}],c),[key,cursor]);
    await Promise.all([write(a,100),write(b,200)]);
    assert.equal(await write(a,150),false);
    const row = await b.evaluate(k=>store.getEntry(k),key);
    assert.equal(row.cursorMillis,200);
    assert.equal(row.items[0].id,200);
    assert.ok(row.revision >= 1);
    await a.evaluate(k=>store.getEntry(k),key);
    assert.equal(await b.evaluate(k=>store.set(k,[{id:'latest'}],200),key),true);
    assert.equal(await a.evaluate(k=>store.set(k,[{id:'stale'}],200),key),false);
    assert.deepEqual(await a.evaluate(k=>store.get(k),key),[{id:'latest'}]);
    await b.evaluate(k=>store.set(k+'0',[{id:3}],300),key);
    await a.evaluate(()=>store.clearByScope('user1'));
    assert.equal(await write(b,400),false);
    assert.equal(await b.evaluate(k=>store.get(k),key),null);
    assert.deepEqual(await b.evaluate(k=>store.get(k+'0'),key),[{id:3}]);
    console.log('Two-tab cursor ordering and exact scope removal passed');
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
