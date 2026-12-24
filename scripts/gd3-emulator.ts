import '@angular/compiler';
import {StandardUsageService} from '../src/app/features/standards/services/standard-usage.service';
import { StateService } from '../src/app/core/services/state.service';
import { StandardCacheService } from '../src/app/features/standards/services/standard-cache.service';
import { signal, Injector,runInInjectionContext } from '@angular/core';
import { AuthService } from '../src/app/core/services/auth.service';
import { FirebaseService } from '../src/app/core/services/firebase.service';
import {StandardCodeRegistryService} from '../src/app/features/standards/services/standard-code-registry.service';
import {StandardCodeRecallService} from '../src/app/features/standards/services/standard-code-recall.service';
import {StandardRequestService} from '../src/app/features/standards/services/standard-request.service';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, getDoc, setDoc, terminate, Timestamp, writeBatch } from 'firebase/firestore';
import { StatsService } from '../src/app/core/services/stats.service';
async function run() {
 const app=initializeApp({projectId:'demo-lims-gd3'});
 const db=getFirestore(app);
 connectFirestoreEmulator(db,'127.0.0.1',18876);
 const APP_ID='gd3-'+Date.now();
 const ref=(path:string)=>doc(db,'artifacts/'+APP_ID+'/'+path);
 const auth={canApprove:()=>true,isManager:()=>true,currentUser:()=>({uid:'a'}),getRequestScope:()=> 'a',canViewReports:()=>true};
 const fb={db,APP_ID};
 const stats=runInInjectionContext(Injector.create({providers:[{provide:FirebaseService,useValue:fb},{provide:AuthService,useValue:auth}]}),()=>new StatsService());
 try {
 const day='2026-03-01', old='2026-02-28';
 const base={status:'approved',sopName:'Q',timestamp:Timestamp.fromDate(new Date('2026-02-28T17:00:00Z'))};
 const rows=[base,{...base,analysisDate:day,approvedAt:base.timestamp},{...base,isVirtualMaster:true},{...base,status:'pending'},{...base,analysisDate:'2026-03-03'},{status:'completed'}];
 for(const [id,row] of rows.entries()) await setDoc(ref('requests/'+id),row);
 await setDoc(ref('monthly_stats/2026-02'),{[old]:{totalBatches:5},'2026-02-05':{totalBatches:3}});
 for(const key of [old,day]) await setDoc(ref('stats_reconciliation/'+key),{statsDate:key,status:'pending'});
 await stats.reconcilePendingStats();
 await stats.runBackfill(old,day,()=>{});
 assert.equal((await getDoc(ref('monthly_stats/2026-03'))).data()?.[day].totalBatches,2);
 assert.deepEqual((await getDoc(ref('monthly_stats/2026-02'))).data(),{'2026-02-05':{totalBatches:3}});
 assert.equal((await getDoc(ref('stats_reconciliation/'+old))).get('status'),'resolved');
 assert.deepEqual((await stats.auditUndatedPage()).ids,['5']);
 console.log('M04 passed');
 const key='2026-03';
 const [home,report]=await Promise.all([stats.getStatsForMonths([key]),stats.getStatsForMonths([key])]);
 assert.equal(home[key],report[key]);
 await stats.incrementStats(new Date('2026-03-01T03:00Z'),'Q','Q',1);
 assert.equal((await stats.getStatsForMonths([key]))[key][day].totalBatches,3);
 auth.getRequestScope=()=> 'b';
 assert.notEqual(home[key],(await stats.getStatsForMonths([key]))[key]);
 console.log('M03 passed');
 const registry=Object.assign(Object.create(StandardCodeRegistryService.prototype),{fb,auth,testCertifiedOverride:false});
 const batch=writeBatch(db);
 for(let i=0;i<301;i++) batch.set(ref('reference_standards/record'+i),{internal_id:'SDHET'});
 batch.set(ref('reference_standards/zz'),{internal_id:' a123 ',_isDeleted:true});
 batch.set(ref('standard_requests/p'),{standardId:'zz',status:'PENDING_RETURN'});
 await batch.commit();
 assert.deepEqual(await registry.findSameCodeCandidateIds(' a123 '),['zz']);
 assert.equal((await registry.findSameCodeRecords('SDHET')).length,0);
 const recall=Object.assign(Object.create(StandardCodeRecallService.prototype),{fb,registry,auth:{...auth,canEditStandards:()=>true}});
 const scanResult=await recall.scanHiddenStandardCodes();
 assert.equal(scanResult.summary.blocked,1);
 assert.ok((await getDoc(ref('standard_code_recall_runs/'+scanResult.runId))).exists());
 console.log('M09 passed');
 const admin={...auth,canAssignStandards:()=>true};
 const mock=Object.assign(Object.create(StandardRequestService.prototype),{fb,auth:admin,purchaseStreams:new Map(),
   readMonitor:{record(){}},publishStandardCacheProjection(){},publishRequestChanges(){},
   activityEvents:{createRef:()=>({id:'event'}),build:()=>({}),setInTransaction(){}},
   notificationCenter:new Proxy({},{get:()=>async()=>{}})});
 const purchase=writeBatch(db);
 for(let i=0;i<105;i++) purchase.set(ref('purchase_requests/'+i),{status:i%2?'PENDING':'ORDERED'});
 await purchase.commit();
 let left=0,right=0;
 const stop=mock.listenToPendingPurchaseRequests((rows:any[])=>left=rows.length);
 const stop2=mock.listenToPendingPurchaseRequests((rows:any[])=>right=rows.length);
 try {
   for(let i=0;i<100&&right!==105;i++) await new Promise(r=>setTimeout(r,30));
   assert.equal(left,105);assert.equal(right,105);assert.equal(mock.purchaseStreams.size,1);
 } finally {stop();stop2();}
 assert.equal(mock.purchaseStreams.size,0);
 await setDoc(ref('reference_standards/S'),{name:'S',manufacturer:'test',cas_number:'test',lot_number:'lot',internal_id:'A321',status:'AVAILABLE',unit:'mg',current_amount:10});
 const pending={lotNumber:'lot',internalId:'A321',unit:'mg',standardId:'S',status:'PENDING_APPROVAL',purpose:'test',standardName:'S',requestedByName:'tester',requestedBy:'a'};
 await setDoc(ref('standard_requests/r'),pending);
 const compete=async(action:()=>Promise<void>)=>{
   const results=await Promise.allSettled([action(),action()]);
   if(!results.some(r=>r.status==='fulfilled')) throw (results[0] as PromiseRejectedResult).reason;
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 };
 await compete(()=>mock.dispenseStandard('r','S','a','tester'));
 await compete(()=>mock.returnStandard('r','S','a','tester',false,2,'mg'));
 assert.equal((await getDoc(ref('reference_standards/S'))).get('current_amount'),8);
 await setDoc(ref('standard_requests/c'),pending);
 await compete(()=>mock.updateRequestStatus('c','REJECTED'));
 assert.equal((await getDoc(ref('reference_standards/S'))).get('current_amount'),8);
 mock.auth={...auth,getDeltaCacheScope:()=> 'a',canAssignStandards:()=>false};
 mock.deltaSync={startSingletonListener:(_:unknown,cb:Function)=>cb([pending,{...pending,requestedBy:'b'},{...pending,_isDeleted:true}])};
 let visible:any[]=[];
 mock.startRequestsListener((rows:any[])=>visible=rows);
 assert.deepEqual(visible,[pending]);
 console.log('M07 passed');
 let reads=0;
 const usage=Object.assign(Object.create(StandardUsageService.prototype),{fb,auth,historyPages:new Map(),readMonitor:{record(){reads++;}}});
 const embedded=(await getDoc(ref('standard_requests/r'))).get('usageLogs')[0];
 const [page]=await Promise.all([usage.getUsageHistoryPage('S'),usage.getUsageHistoryPage('S')]);
 assert.equal(reads,1);
 assert.deepEqual(page.items,[embedded]);
 const t=embedded.timestamp;
 const range=await usage.queryUsageLogsByDateRange(t,t);
 assert.equal(range.items.length,1);
 assert.equal(range.items[0].id,embedded.id);
 assert.equal(range.items[0].amount_used,2);
 assert.equal(range.items[0].userId,'a');
 for(const id of ['x','y','z']) await setDoc(ref('standard_usages/'+id),{...embedded,id,timestamp:t-1,_isDeleted:id==='y',amount_used:3});
 const first=await usage.queryUsageLogsByDateRange(t-1,t-1,2);
 const next=await usage.queryUsageLogsByDateRange(t-1,t-1,2,first.lastDoc);
 assert.deepEqual([...first.items,...next.items].map(x=>x.id),['z','x']);
 await setDoc(ref('standard_usages/x'),{amount_used:4},{merge:true});
 assert.equal((await usage.queryUsageLogsByDateRange(t-1,t-1)).items.reduce((sum:number,l:any)=>sum+l.amount_used,0),7);
 assert.equal((await usage.queryUsageLogsBeforeTimestamp(t-1,1,'z')).items[0].id,'x');
 usage.invalidateUsageHistory();
 await usage.getUsageHistoryPage('S');
 assert.equal(reads,2);
 console.log('M08 passed');
 const warehouse=Object.assign(Object.create(StateService.prototype),{
   fb,auth:{...admin,hasPermission:()=>true},initGeneration:1,REPORT_COLLECTION_PAGE_SIZE:2,
   ON_DEMAND_CACHE_TTL_MS:60000,readMonitor:{record(){}},
   injector:{get:()=>Object.assign(Object.create(StandardCacheService.prototype),{fb,auth:{getDeltaCacheScope:()=>'a'},readMonitor:{record(){}}})},
   borrowedStandardRequests:signal([]),standards:signal([])
 });
 for(const id of ['a','b','d','e','f']) {
   await setDoc(ref('standard_requests/report'+id),{...pending,requestDate:id==='a'?1:2,requestedBy:id,status:'IN_PROGRESS',_isDeleted:id==='e',rolledBackAt:id==='f'?2:null});
   await setDoc(ref('reference_standards/report'+id),{status:id==='f'?'DELETED':'AVAILABLE',_isDeleted:id==='e'});
 }
 const [loans,catalogue]=await Promise.all([warehouse.loadBorrowedStandards(),warehouse.loadReferenceStandards()]);
 assert.equal(loans.loaded,3);assert.equal(catalogue.loaded,4);
 assert.deepEqual(warehouse.borrowedStandardRequests().map((r:any)=>r.requestedBy),['b','d','a']);
 assert.equal((await warehouse.loadBorrowedStandards()).reads,0);
 warehouse.auth={...auth,canAssignStandards:()=>false,canViewStandardLogs:()=>false,canDeleteStandardLogs:()=>false,canViewReports:()=>false,getRequestScope:()=> 'personal'};
 assert.equal((await warehouse.loadBorrowedStandards()).loaded,1);
 assert.equal(warehouse.borrowedStandardRequests()[0].requestedBy,'a');
 console.log('M05 passed');
 } finally {await terminate(db);await deleteApp(app);}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
