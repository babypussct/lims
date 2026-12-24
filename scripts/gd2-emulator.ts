import { resolveBatchSop } from '../src/app/core/services/sop-version';
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { strict as assert } from 'node:assert';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, getDoc, setDoc, terminate, writeBatch, where, Timestamp } from 'firebase/firestore';
import { FirebaseService } from '../src/app/core/services/firebase.service';
import { DeltaSyncService } from '../src/app/core/services/delta-sync.service';
import { FirestoreReadMonitor } from '../src/app/core/services/firestore-read-monitor.service';
import { AuthService } from '../src/app/core/services/auth.service';
import { RecipeService } from '../src/app/features/recipes/recipe.service';
import { MatrixTypeService } from '../src/app/features/config/matrix-type.service';
import { MasterDeviceService } from '../src/app/features/config/master-device.service';
import { SampleDescriptionMasterService } from '../src/app/features/config/sample-description-master.service';
import { InventoryService } from '../src/app/features/inventory/inventory.service';
import { SopService } from '../src/app/features/sop/services/sop.service';

async function run() {
  const app = initializeApp({projectId:'demo-lims-gd2'});
  const db = getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',18876);
  const APP_ID = 'gd2-'+Date.now();
  const ref = (path:string)=>doc(db,'artifacts/'+APP_ID+'/'+path);
  const revisions = new Map<string,number>();
  let scope = 'A';
  const auth = {getRequestScope:()=>scope};
  const fb = {APP_ID,db,catalogueVersion:(key:string)=>revisions.get(key)??0,
    updateMetadata:async(key:string)=>revisions.set(key,(revisions.get(key)??0)+1)};
  let pages = 0;
  const injector = Injector.create({providers:[{provide:FirestoreReadMonitor,useValue:{record(kind:string,_path:string,_n:number,info:any){if(kind==='getDocs' && info?.phase==='batch') pages++;}}},{provide:FirebaseService,useValue:fb},{provide:AuthService,useValue:auth}]});
  try {
    const delta=runInInjectionContext(injector,()=>new DeltaSyncService());
    const rows=writeBatch(db);
    for(let i=0;i<500;i++) rows.set(ref('catalogue/'+i),{lastUpdated:1000});
    await rows.commit();
    await setDoc(ref('catalogue/missing'),{name:'no timestamp'});
    await setDoc(ref('catalogue/hidden'),{_isDeleted:true});
    const config={collectionPath:'artifacts/'+APP_ID+'/catalogue',cacheKey:'cat__ds3__a',cursorKey:'catCursor__ds3__a',
      initialCollectionScan:true,maxCacheSize:3,orderByField:'lastUpdated'};
    const stop=delta.startSingletonListener(config,()=>{});
    const secondStop=delta.startSingletonListener(config,()=>{});
    try {
      assert.equal(await delta.waitForSingletonReady(config.cacheKey),true);
      assert.equal(delta.getCoverage(config.cacheKey),'partial');
      const [one,two]=await Promise.all([delta.completeCatalogue<any>(config.cacheKey),delta.completeCatalogue<any>(config.cacheKey)]);
      assert.equal(one.length,501);
      assert.ok(one.some(i=>i.id==='missing'));
      assert.equal(two.length,501);
      assert.equal(pages,2);
      secondStop();
      assert.equal(delta.getSingletonStatus(config.cacheKey),'listening');
    } finally {secondStop();stop();}
    assert.equal(delta.getSingletonStatus(config.cacheKey),null);
    const initial=Timestamp.now();
    const pendingRef=ref('requests/P');
    await setDoc(pendingRef,{status:'pending',lastUpdated:initial});
    let seen:string[]=[];
    const stopPending=delta.startSingletonListener({
      cacheKey:'pending__ds3__a',cursorKey:'pendingCursor__ds3__a',
      collectionPath:'artifacts/'+APP_ID+'/requests',orderByField:'lastUpdated',
      queryConstraints:[where('status','==','pending')],listenerQueryConstraints:[],
      isDeletedFn:row=>row.status!=='pending'||row._isDeleted
    },items=>{seen=items.map(row=>row.id!);});
    async function expectRows(count:number) {
      for(let n=0;n<100&&seen.length!==count;n++) await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal(seen.length,count);
    }
    try {
      await expectRows(1);
      await setDoc(pendingRef,{status:'approved',lastUpdated:initial});
      await expectRows(0);
      await setDoc(ref('requests/L'),{status:'pending',lastUpdated:Timestamp.fromMillis(initial.toMillis()-1)});
      await expectRows(1);
      await setDoc(ref('requests/L'),{status:'pending',_isDeleted:true,lastUpdated:Timestamp.now()});
      await expectRows(0);
    } finally {stopPending();}
    console.log('M02 passed');
    const [matrix,device,description,recipe] = runInInjectionContext(injector,()=>
      [new MatrixTypeService(),new MasterDeviceService(),new SampleDescriptionMasterService(),new RecipeService()] as const);
    await matrix.save({id:'M',name:'old'} as any);
    const [first,second]=await Promise.all([matrix.getAll(),matrix.getAll()]);
    assert.equal(first,second);
    const devices=await device.getAll();
    await matrix.save({id:'M',name:'new'} as any);
    assert.equal((await matrix.getAll())[0].name,'new');
    assert.equal(first[0].name,'old');
    assert.equal(devices,await device.getAll());
    await setDoc(ref('sample_description_master/S'),{name:'S',isActive:true});
    assert.equal((await description.getActive()).length,1);
    await setDoc(ref('sample_description_master/S'),{name:'S',isActive:false});
    await fb.updateMetadata('sample_description_master');
    assert.equal((await description.getActive()).length,0);
    await recipe.saveRecipe({id:'R',name:'old'} as any);
    const draft=(await recipe.getAllRecipes())[0];
    await recipe.saveRecipe({id:'R',name:'new'} as any);
    assert.equal((await recipe.getRecipesByIds(['R']))[0].name,'new');
    assert.equal(draft.name,'old');
    const late=recipe.getAllRecipes(true);
    scope='B';
    await assert.rejects(late,/CATALOGUE_CHANGED/);
    assert.notEqual(await device.getAll(),devices);
    console.log('M13 M12 passed');

    const sop=Object.assign(Object.create(SopService.prototype),{firebaseService:fb,state:{publishSopChanges(){}}});
    const original={id:'Q',name:'original',version:1,lastUpdated:1000};
    await setDoc(ref('sops/Q'),original);
    await sop.saveSop({...original,name:'edited',version:2},original);
    await assert.rejects(sop.saveSop({...original,name:'late'},original),/SOP đã thay đổi/);
    assert.equal((await getDoc(ref('sops/Q'))).get('name'),'edited');
    const history=writeBatch(db);
    for(let i=0;i<103;i++) history.set(ref('sops/Q/history/'+i),{version:i+3});
    await history.commit();
    const archive=await sop.getSopHistory('Q');
    assert.equal(archive.length,104);
    assert.equal(archive.at(-1).name,'original');
    const edited = {id:'Q',name:'edited',version:2} as any;
    assert.equal((await resolveBatchSop(db,APP_ID,'Q',1,edited))?.name,'original');
    assert.equal(await resolveBatchSop(db,APP_ID,'Q',2,edited),edited);
    await assert.rejects(resolveBatchSop(db,APP_ID,'Q',999,edited),/SOP_VERSION_UNRESOLVED/);
    await setDoc(ref('sops/Q/history/duplicate'),original);
    await assert.rejects(resolveBatchSop(db,APP_ID,'Q',1,edited),/SOP_VERSION_UNRESOLVED/);
    console.log('M11 passed');

    const inv=Object.assign(Object.create(InventoryService.prototype),{fb,auth,inFlightItemReads:new Map(),
      readMonitor:{record(){}},invalidateLocalInventoryCache(){},
      activityEvents:{createRef:()=>({id:'test'}),build:()=>({}),setInTransaction(){}},
      state:{inventory:()=>[],getCurrentUserName:()=>scope,publishInventoryChanges(){}}});
    await setDoc(ref('inventory/I'),{stock:20,threshold:1,gtin:'G',ref_code:'REF'});
    assert.equal((await inv.getItemByGtin('G')).id,'I');
    assert.equal((await inv.getItemByGtin('REF')).id,'I');
    await Promise.all([inv.updateStock('I',0,4),inv.updateStock('I',0,-2)]);
    assert.equal((await inv.getItemsByIdsFresh(['I','I']))[0].stock,22);
    const batch=writeBatch(db);
    for(let i=0;i<500;i++) batch.set(ref('inventory/I/history/'+i),{n:i});
    await batch.commit();
    assert.equal((await inv.getStockCard('I')).length,502);
    inv.pageLoads=new Map();
    const tied=Timestamp.now();
    for(const id of ['A','B','C']) await setDoc(ref('inventory/'+id),{id,lastUpdated:tied,stock:12});
    const [p1,p2]=await Promise.all([inv.getInventoryPage(2,null,'all',''),inv.getInventoryPage(2,null,'all','')]);
    assert.equal(p1,p2);
    const next=await inv.getInventoryPage(2,p1.lastDoc,'all','');
    assert.equal(new Set([...p1.items,...next.items].map(item=>item.id)).size,4);
    console.log('M10 passed');
  } finally {injector.destroy(); await terminate(db); await deleteApp(app);}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
