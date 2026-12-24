// Run against fresh demo Auth/Firestore emulators and a local Angular build.
const {chromium} = require('playwright-core');
const {randomUUID} = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
const projectId = 'demo-lims-gd3';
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

const password = randomUUID();
const dist = path.resolve(process.argv[2]);
async function account(name, perms) {
  const email = name+randomUUID()+'@example.test';
  const {uid} = await auth.createUser({email,password,emailVerified:true});
  const ref = root.collection('users').doc(uid);
  await ref.set({uid,email,displayName:name,role:'staff',roleId:'gd3',customPermissions:perms,localPasswordConfigured:true});
  return {ref,email,uid};
}
async function run(browser, personal) {
  const a = await account('Alpha',['report_view','standard_view','inventory_view','sop_view','log_view']);
  await root.collection('roles_config').doc('gd3').set({permissions:[]});
  for(const [i,status] of ['IN_PROGRESS','IN_PROGRESS','REJECTED','IN_PROGRESS'].entries()){
    await root.collection('standard_requests').doc('r'+i).set({
      requestedBy:'user'+i,requestedByName:'User'+i,standardName:'S'+i,lotNumber:'L'+i,
      requestDate:i===0?1:Date.now(),status,_isDeleted:i===3
    });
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
    await login(a);
    await page.goto(origin+'/#/stats');
    await page.getByText(/5. Sức khỏe/).first().click();
    const value=page.getByText('Đang mượn / sử dụng',{exact:true}).locator('..').getByText('2',{exact:true});
    await value.waitFor();
    await page.evaluate(()=>{ window.print=()=>{document.body.dataset.printReady='yes'}; });
    await page.getByText('In tình trạng kho chuẩn').click();
    await page.waitForFunction(()=>document.body.dataset.printReady==='yes');
    await page.emulateMedia({media:'print'});
    const printed=page.locator('#print-container');
    assert.match(await printed.innerText(),/Đang mượn: 2/);
    assert.deepEqual(await printed.locator('tbody tr td:nth-child(2)').allTextContents(),['User1','User0']);
    assert.ok((await page.pdf()).length>1000);
    await page.emulateMedia({media:'screen'});
    console.log('screen + print OK');
    await page.getByText('Xuất báo cáo',{exact:true}).first().click();
    const modal=page.locator('app-export-modal');
    for (const text of ['1. Báo cáo','2. Dữ liệu','3. Tần suất','5. Tình trạng']) await modal.getByText(text).first().click();
    const [file]=await Promise.all([page.waitForEvent('download'),modal.locator('button:has(.fa-cloud-arrow-down)').click()]);
    const xlsx=require('xlsx');
    const sheet=xlsx.readFile(await file.path()).Sheets.Standards;
    assert.equal(sheet.B9.v,2);
    assert.deepEqual([sheet.B17.v,sheet.B18.v],['User1','User0']);
    assert.ok(!sheet.B19);
    console.log('Excel OK');
  } catch(e) {
    console.log((await page.locator('body').innerText()).slice(-420));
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

 } finally {
   server.close();
   await browser?.close();
   await db.terminate();
 }
})().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
