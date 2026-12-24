// Run against fresh demo Auth/Firestore emulators and a local Angular build.
const {chromium} = require('playwright-core');
const {randomUUID} = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
const projectId = 'demo-lims-gd1';
const appId = 'lims-cloud-fixed';
Object.assign(process.env, {
  FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',
  LIMS_APP_ID:appId, GCLOUD_PROJECT:projectId, OAUTH_COOKIE_SECRET:randomUUID()
});
require('../api/_lib/firebase-admin.ts').initializeFirebaseAdminIfNeeded();
const auth = require('firebase-admin/auth').getAuth();
const db = require('firebase-admin/firestore').getFirestore();
const {Timestamp} = require('firebase-admin/firestore');
const root = db.doc('artifacts/'+appId);
const origin = 'http://127.0.0.1:4179';
const marker = 'GD1-'+randomUUID().slice(0,8);
const password = randomUUID();
const dist = path.resolve(process.argv[2]);
async function account(name, perms) {
  const email = name+randomUUID()+'@example.test';
  const {uid} = await auth.createUser({email,password,emailVerified:true});
  const ref = root.collection('users').doc(uid);
  await ref.set({uid,email,displayName:name,role:'staff',roleId:'gd1',customPermissions:perms,localPasswordConfigured:true});
  return {ref,email,uid};
}
async function run(browser, personal) {
  const a = await account('Alpha',['inventory_view']);
  const b = await account('Beta',[]);
  await root.collection('roles_config').doc('gd1').set({permissions:[]});
  await root.collection('inventory').doc(marker).set({id:marker,name:marker,stock:10,unit:'g',lastUpdated:Timestamp.now()});
  // Use only synthetic identities from the local Auth emulator. The real
  // download handler checks actor and cookie. Only Google's file is stubbed.
  const download = require('../api/google/drive/download.ts').default;
  const {encryptCookie,GOOGLE_SESSION_COOKIE}=require('../api/_lib/google-oauth.ts');
  const accessToken=randomUUID();
  const cookie=GOOGLE_SESSION_COOKIE+'='+encryptCookie({
    mode:'drive', actorUid:a.uid, accessToken, expiresAt:Date.now()+3600000
  });
  async function privateFile(user, expected) {
    const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:user.email,password,returnSecureToken:true})
    });
    const {idToken,localId}=await response.json();
    assert.equal(localId,user.uid);
    const req={method:'GET',headers:{cookie,authorization:'Bearer '+idToken},
      query:{fileId:'gd1-private',exportMimeType:'application/pdf'}};
    const res={setHeader(){},status(n){this.code=n;return this;},json(){},send(data){this.data=data;}};
    const original=global.fetch;
    let upstream=0;
    try {
      global.fetch=async (url,options)=>{
        if(new URL(url.url||url).hostname==='127.0.0.1') return original(url,options);
        assert.equal(new URL(url).hostname,'www.googleapis.com');
        assert.ok(options.headers.Authorization==='Bearer '+accessToken);
        upstream++;
        return new Response(marker);
      };
      await download(req,res);
    } finally { global.fetch=original; }
    assert.equal(res.code,expected);
    assert.equal(upstream,expected===200?1:0);
    assert.equal(res.data?.toString(),expected===200?marker:undefined);
    console.log('Drive',user===a?'A':'B',res.code);
  }
  const ctx = await browser.newContext({serviceWorkers:'block'});
  await ctx.addInitScript(projectId => {
    window.__LIMS_FIREBASE_EMULATOR__={projectId,firestoreHost:'127.0.0.1',firestorePort:8080,authUrl:'http://127.0.0.1:9099'};
  },projectId);

  await ctx.route('**/*',async r=>{
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.abort();
    if (['9099','8080'].includes(u.port) || (u.origin===origin && u.pathname==='/')) return r.continue();
    if (u.origin!==origin || u.pathname.startsWith('/api/')) return r.fulfill({status:404,body:'{}'});
    const file = path.join(dist,u.pathname==='/'?'index.html':u.pathname);
    if (!file.startsWith(dist+path.sep)) return r.abort();
    return r.fulfill({path:file}).catch(()=>r.abort());
  });
  const page = await ctx.newPage();
  const inventoryLoaded = () => page.evaluate(() =>
    window.__limsFirestoreReads.snapshot().some(row=>row.path.endsWith('/inventory')));
  page.setDefaultTimeout(14000);
  async function login(user){
    await page.goto(origin+'/#/login');
    await page.locator('#login-tab-password').click();
    if (personal) await page.locator('#device-mode-personal').click();
    await page.locator('#login-email').fill(user.email);
    await page.locator('#login-password').fill(password);
    await page.locator('#login-password').press('Enter');
    await page.locator('[aria-label="Mở menu tài khoản"]').first().waitFor();
    console.log('login OK',page.url());
  }
  try {
    for (const route of ['privacy-policy','terms-of-service','changelog','help']) {
      await page.goto(origin+'/#/'+route);
      await page.locator(route==='help'?'app-help-shell':'app-'+route).first().waitFor();
    }
    assert.equal(await inventoryLoaded(),false);
    await login(a);
    await page.goto(origin+'/#/inventory');
    await page.getByText(marker,{exact:true}).filter({visible:true}).first().waitFor();
    const cached = async value=>{
      const handle=await page.waitForFunction(async ({marker,value})=>{
        if (!(await indexedDB.databases()).some(db=>db.name==='lims_delta_sync_v1')) return !value;
        const database=await new Promise(resolve=>{
          const req=indexedDB.open('lims_delta_sync_v1');
          req.onsuccess=()=>resolve(req.result);
        });
        try {
          const rows=await new Promise(resolve=>{
            const req=database.transaction('cache_entries').objectStore('cache_entries').getAll();
            req.onsuccess=()=>resolve(req.result);
          });
          return rows.some(row=>row.key.startsWith('lims_inventory_cache_') &&
            row.items.some(item=>item.name===marker))===value;
        } finally { database.close(); }
      },{marker,value},{polling:150});
      await handle.dispose();
    };
    assert.equal(await page.evaluate(()=>localStorage.getItem('lims_device_mode')),personal?'personal':'shared');
    await cached(personal);
    assert.equal(await page.evaluate(marker=>Object.values(localStorage).some(v=>v.includes(marker)),marker),false);
    console.log('A inventory visible, persisted only on personal devices',personal);
    const menu=page.locator('[aria-label="Mở menu tài khoản"]').first();
    const absent=async()=>{
      await cached(false);
      assert.equal(await page.getByText(marker,{exact:true}).count(),0);
      assert.equal(await page.evaluate(marker=>Object.values(localStorage).some(v=>v.includes(marker)),marker),false);
    };
    assert.equal(await inventoryLoaded(),true);
    await privateFile(a,200);
    await page.goto(origin+'/#/privacy-policy');
    await page.locator('app-privacy-policy').waitFor();
    await page.reload();
    await page.locator('app-privacy-policy').waitFor();
    await menu.waitFor();
    assert.equal(await inventoryLoaded(),false);
    await page.goto(origin+'/#/inventory');
    await page.getByText(marker,{exact:true}).filter({visible:true}).first().waitFor();
    await cached(personal);
    console.log('Public pages and return to inventory OK');
    await a.ref.update({customPermissions:[]});
    await page.getByText(marker,{exact:true}).first().waitFor({state:'detached'});
    await absent();
    console.log('live revoke OK');
    await page.reload();
    await menu.waitFor();
    await page.waitForURL(url=>!url.hash.startsWith('#/inventory'));
    await absent();
    console.log('reload OK');
    await a.ref.update({role:'pending'});
    await page.getByText('Đang Chờ Phê Duyệt',{exact:true}).waitFor();
    await privateFile(a,403);
    await page.reload();
    await page.getByText('Đang Chờ Phê Duyệt',{exact:true}).waitFor();
    await absent();
    await page.getByRole('button',{name:/Đăng Xuất/i}).first().click();
    await page.locator('#login-tab-password').waitFor();
    await login(b);
    await privateFile(b,403);
    await page.evaluate(()=>{location.hash='/inventory';});
    await page.waitForURL(url=>url.hash.startsWith('#/403') && url.hash.includes('inventory_view'));
    await menu.waitFor();
    await absent();
    await page.goBack();
    await menu.waitFor();
    await absent();
    console.log('B denied previous route, back navigation and cache');
  } catch(e) {
    console.log('Failed at',new URL(page.url()).hash.split('?')[0]);
    throw e;
  } finally {
    await ctx.close();
  }
}
(async()=>{
 const server=require('node:http').createServer((req,res)=>{
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.end(require('node:fs').readFileSync(path.join(dist,'index.html')));
 });
 await new Promise(resolve=>server.listen(4179,'127.0.0.1',resolve));
 let browser;
 try {
   browser=await chromium.launch({channel:'chrome',headless:true});
   await run(browser,true);
   await run(browser,false);
 } finally {
   server.close();
   await browser?.close();
   await db.terminate();
 }
})().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
