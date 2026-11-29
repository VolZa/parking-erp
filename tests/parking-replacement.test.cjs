// Personal and vehicle data below are deliberately synthetic test fixtures.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
const headers=['Notes','SpotId','CheckOut','Plate','Id','CreatedBy','CheckIn','IsShared','MiddleName','LastName','FirstName','Brand','Model','Room','Phones','StatedDuration','Tips','VehiclePhotoFileId'];
const token='10000000-0000-4000-8000-000000000001',otherToken='10000000-0000-4000-8000-000000000002';const now='2026-11-28T09:10:11.123Z';
const old={Id:'old',Plate:'OLD',SpotId:2,CheckIn:'2026-11-27T07:00:00Z',CheckOut:'',CreatedBy:1,IsShared:false,Notes:'historic',VehiclePhotoFileId:'photo',Tips:10};
function server(options={}){
 const h=options.headers??headers;const rows=[h,...(options.records??[old,{...old,Id:'neighbor',Plate:'OTHER',SpotId:10}]).map(r=>h.map(f=>r[f]??''))];let held=false,uuid=0;
 const calls={lock:0,release:0,insert:0,newWrite:0,checkout:0,restore:0,flush:0,clock:0,reads:0};
 class Clock extends Date{constructor(...args){if(args.length)super(...args);else{super(now);assert.equal(held,true);calls.clock++;}}}
 const sheet={getLastColumn:()=>h.length,getLastRow:()=>rows.length,getDataRange(){return{getValues(){calls.reads++;if(options.recoveryReadError&&calls.reads>1)throw Error('PRIVATE READ');return rows.map(r=>r.slice());},getDisplayValues(){return rows.map(r=>r.map(v=>String(v??'')));}};},
 insertRowAfter(index){assert.equal(held,true);assert.equal(index,1);calls.insert++;if(options.insertError==='before')throw Error('PRIVATE INSERT');rows.splice(1,0,h.map(()=>''));if(options.insertError==='after')throw Error('PRIVATE INSERT');},
 getRange(row,col,height,width){return{
 getValues:()=>rows.slice(row-1,row-1+height).map(r=>r.slice(col-1,col-1+width)),getValue:()=>rows[row-1]?.[col-1],
 setValue(value){assert.equal(held,true);assert.equal(h[col-1],'CheckOut');assert.equal(value.toISOString(),now);calls.checkout++;if(options.checkoutError==='before'||(options.failCheckout===calls.checkout&&options.failPhase==='before'))throw Error('PRIVATE OLD WRITE');rows[row-1][col-1]=value;if(options.onCheckout)options.onCheckout(ctx);if(options.checkoutError==='after'||(options.failCheckout===calls.checkout&&options.failPhase==='after'))throw Error('PRIVATE OLD WRITE');},
 clearContent(){assert.equal(held,true);assert.equal(h[col-1],'CheckOut');calls.restore++;if(options.restoreError)throw Error('PRIVATE RESTORE');rows[row-1][col-1]='';},
 setValues(values){assert.equal(held,true);assert.equal(row,2);assert.equal(col,1);assert.equal(width,h.length);calls.newWrite++;if(options.changeOldTime){const prev=rows.find(r=>r[h.indexOf('Id')]==='old');prev[h.indexOf('CheckOut')]=new Date('2026-11-28T10:00:00Z');}if(options.writeError==='before')throw Error('PRIVATE NEW WRITE');if(options.writeError==='partial'){rows[1][h.indexOf('Plate')]='PARTIAL';throw Error('PRIVATE PARTIAL');}values.forEach((r,i)=>r.forEach((v,j)=>rows[row-1+i][col-1+j]=v));if(options.writeError==='after')throw Error('PRIVATE NEW WRITE');}
 };},deleteRow(){throw Error('Never delete rows');},appendRow(){throw Error('Never append');}};
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,Date:Clock,console:{info(){},error(){}},Utilities:{getUuid:()=>++uuid===1?token:otherToken},LockService:{getScriptLock:()=>({tryLock(){calls.lock++;if(options.busy||held)return false;held=true;return true;},releaseLock(){assert.equal(held,true);held=false;calls.release++;if(options.releaseError)throw Error('PRIVATE RELEASE');}})},SpreadsheetApp:{openById(){return{getSheetByName(name){if(name==='Parkings')return sheet;if(name==='Employees')return{getDataRange:()=>({getValues:()=>[['Id','Name','Role','IsActive'],[1,'Employee','attendant',options.inactive!==true]]})};if(name==='ParkingSpots')return{getDataRange:()=>({getValues:()=>[['Id','Name'],[2,'Second'],[10,'Tenth']]})};throw Error('Unexpected sheet');}};},flush(){assert.equal(held,true);calls.flush++;if(options.flushError)throw Error('PRIVATE FLUSH');}}});vm.runInContext(code,ctx);
 const payload={Plate:'new',EmployeeId:1,SpotId:2,Tips:0,FullName:'Last First',Notes:'new'};
 return{ctx,rows,calls,options,held:()=>held,record:id=>rows.find(r=>r[h.indexOf('Id')]===id),value:(id,f)=>rows.find(r=>r[h.indexOf('Id')]===id)?.[h.indexOf(f)],register:(extra={},previous='old',id=token)=>ctx.registerParkingOnSpot({...payload,...extra},previous,id),status:(id=token,previous='old')=>JSON.parse(JSON.stringify(ctx.getSpotRegistrationStatus(id,previous)))};
}

test('spot preflight is read-only, exposes current record Id and plate and allocates a stable registration UUID',()=>{
 const s=server();const before=JSON.stringify(s.rows);const state=JSON.parse(JSON.stringify(s.ctx.getSpotRegistrationState(2)));assert.deepEqual(state,{SpotId:2,Name:'Second',Active:[{Id:'old',Plate:'OLD',SpotName:'Second'}],RegistrationId:token});assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.lock,0);assert.equal(s.calls.insert,0);
});

test('free spot registration creates row 2 with a new Id and server time without touching another spot',()=>{
 const s=server({records:[old]});const before=s.record('old').slice();const result=JSON.parse(JSON.stringify(s.register({SpotId:10},'')));assert.deepEqual(result,{Id:token,Plate:'NEW',CheckIn:now,Closed:[],ReplacedId:'',ReplacedCheckOut:''});assert.equal(s.calls.checkout,0);assert.equal(s.value(token,'SpotId'),10);assert.equal(s.value(token,'Tips'),0);assert.deepEqual(s.record('old'),before);assert.equal(s.calls.clock,1);assert.equal(s.calls.release,1);assert.equal(s.held(),false);
});

test('confirmed replacement closes exactly the confirmed row, retains its history and creates row 2 at the same server time',()=>{
 const s=server();const before=s.record('old').slice(),neighbor=s.record('neighbor').slice();const result=JSON.parse(JSON.stringify(s.register()));assert.equal(result.ReplacedId,'old');assert.equal(result.ReplacedCheckOut,now);assert.equal(result.CheckIn,now);assert.equal(s.rows[1][headers.indexOf('Id')],token);assert.equal(s.value('old','CheckOut').toISOString(),now);assert.equal(s.calls.checkout,1);assert.equal(s.calls.newWrite,1);assert.equal(s.calls.clock,1);assert.equal(s.calls.release,1);
 for(let i=0;i<headers.length;i++)if(headers[i]!=='CheckOut')assert.equal(s.record('old')[i],before[i]);assert.deepEqual(s.record('neighbor'),neighbor);assert.equal(s.value(token,'CheckOut'),'');assert.equal(s.value(token,'VehiclePhotoFileId'),'');
});

test('multiple active cars, stale confirmations, duplicate target Ids and invalid request keys never write',()=>{
 const cases=[{options:{records:[old,{...old,Id:'second'}]},previous:'old'},{options:{},previous:''},{options:{records:[{...old,CheckOut:'2026-11-28T08:00:00Z'}]},previous:'old'},{options:{records:[old,{...old,SpotId:10}]},previous:'old'},{options:{},previous:'missing'}];
 for(const c of cases){const s=server(c.options);const before=JSON.stringify(s.rows);assert.throws(()=>s.register({},c.previous),/SPOT_CONFLICT/);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,0);assert.equal(s.calls.release,1);}
 for(const id of ['',null,'not-uuid',123]){const s=server();assert.throws(()=>s.register({},'old',id),/SPOT_CONFLICT/);assert.equal(s.calls.lock,0);}
});

test('all new parking validations and headers are checked under lock before insertion or CheckOut',()=>{
 for(const extra of [{Plate:' '},{EmployeeId:999},{SpotId:999},{Tips:-1},{Tips:'10'},{FullName:'One Two Three Four'},{Room:123}]){const s=server();assert.throws(()=>s.register(extra));assert.equal(s.calls.insert,0);assert.equal(s.calls.checkout,0);assert.equal(s.calls.release,1);}
 for(const options of [{inactive:true},{headers:headers.filter(h=>h!=='CheckOut')},{headers:[...headers,'SpotId']}]){const s=server(options);assert.throws(()=>s.register());assert.equal(s.calls.insert,0);assert.equal(s.calls.release,1);}
});

test('two operators confirming the same car cannot close the replacement; a busy concurrent request is rejected',()=>{
 const s=server();s.register();assert.throws(()=>s.register({},'old',otherToken),/SPOT_CONFLICT/);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,1);assert.equal(s.value(token,'CheckOut'),'');
 let blocked=false;const concurrent=server({onCheckout(ctx){assert.throws(()=>ctx.registerParkingOnSpot({Plate:'SECOND',EmployeeId:1,SpotId:2},'old',otherToken),/SPOT_CONFLICT/);blocked=true;}});concurrent.register();assert.equal(blocked,true);assert.equal(concurrent.calls.insert,1);assert.equal(concurrent.calls.release,1);
});

test('repeated request is idempotent, and reusing its UUID with different data is rejected',()=>{
 const s=server();const first=JSON.stringify(s.register());const before=JSON.stringify(s.rows);assert.equal(JSON.stringify(s.register()),first);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,1);assert.equal(s.calls.clock,1);assert.throws(()=>s.register({Plate:'DIFFERENT'}),/SPOT_CONFLICT/);assert.equal(s.calls.insert,1);
});

for(const options of [{checkoutError:'before'},{checkoutError:'after'},{writeError:'before'}])test('failed old/new write safely restores the previous active state only when staged row is provably empty: '+JSON.stringify(options),()=>{
 const s=server(options);assert.throws(()=>s.register(),/SPOT_ROLLED_BACK/);assert.equal(s.value('old','CheckOut'),'');assert.equal(s.value(token,'Id'),undefined);assert.equal(s.rows.length,4);assert.ok(s.rows[1].every(v=>v===''));assert.equal(s.calls.release,1);assert.equal(s.status().NewFound,false);assert.equal(s.status().PreviousCheckOut,'');
});

for(const options of [{insertError:'before'},{insertError:'after'},{writeError:'partial'},{writeError:'after'},{flushError:true},{writeError:'before',restoreError:true},{writeError:'before',recoveryReadError:true},{writeError:'before',changeOldTime:true}])test('uncertain/partial failures never delete rows, retry writes or overwrite an externally changed departure: '+JSON.stringify(options),()=>{
 const s=server(options);const neighbor=s.record('neighbor').slice();assert.throws(()=>s.register(),e=>/SPOT_UNCERTAIN/.test(e.message)&&!/PRIVATE/.test(e.message));assert.equal(s.calls.insert,1);assert.equal(s.calls.newWrite<=1,true);assert.equal(s.calls.checkout<=1,true);assert.deepEqual(s.record('neighbor'),neighbor);assert.equal(s.calls.release,1);assert.equal(s.held(),false);
 if(options.writeError==='partial')assert.equal(s.rows[1][headers.indexOf('Plate')],'PARTIAL');if(options.changeOldTime)assert.equal(s.value('old','CheckOut').toISOString(),'2026-11-28T10:00:00.000Z');
 if(options.writeError==='after'||options.flushError){const state=s.status();assert.equal(state.NewFound,true);assert.equal(state.PreviousCheckOut,now);s.options.writeError=undefined;s.options.flushError=false;assert.equal(s.register().Id,token);assert.equal(s.calls.insert,1);}
});

test('read-only result verification distinguishes success, no new record, and incomplete partial records',()=>{
 const s=server();const before=JSON.stringify(s.rows);assert.deepEqual(s.status(),{NewFound:false,NewId:'',NewPlate:'',NewCheckIn:'',Previous:[{Id:'old',Found:true,CheckOut:''}],PreviousFound:true,PreviousCheckOut:''});assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.lock,0);s.register();const state=s.status();assert.equal(state.NewId,token);assert.equal(state.NewCheckIn,now);assert.equal(state.PreviousCheckOut,now);assert.equal(s.calls.lock,1);
 const partial=server({records:[old,{Id:token,Plate:'PARTIAL',SpotId:2}]});assert.equal(partial.status().NewFound,true);assert.equal(partial.status().NewCheckIn,'');assert.equal(partial.calls.insert,0);
});


test('two operators seeing a free spot cannot replace a car without a fresh explicit confirmation',()=>{
 const s=server({records:[]});s.register({},'');assert.throws(()=>s.register({},'',otherToken),/SPOT_CONFLICT/);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,0);assert.equal(s.value(token,'CheckOut'),'');
});
test('a staging row filled outside the script lock is never overwritten or deleted',()=>{
 const s=server();s.options.onCheckout=()=>{s.rows[1][headers.indexOf('Notes')]='EXTERNAL DATA';};assert.throws(()=>s.register(),/SPOT_UNCERTAIN/);assert.equal(s.rows[1][headers.indexOf('Notes')],'EXTERNAL DATA');assert.equal(s.calls.newWrite,0);assert.equal(s.value('old','CheckOut').toISOString(),now);assert.equal(s.calls.restore,0);
});
test('lock release failure reports uncertainty but read-only verification confirms the completed writes',()=>{
 const s=server({releaseError:true});assert.throws(()=>s.register(),/SPOT_UNCERTAIN/);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,1);assert.equal(s.status().NewFound,true);assert.equal(s.status().PreviousCheckOut,now);assert.equal(s.held(),false);
});

// TASK-013.1: independent car and destination conflicts, deduplicated under one lock.
const car={...old,Id:'car',Plate:'АХ 0000 ХА',SpotId:10};
function combined(options={}){return server({records:[car,old,{...old,Id:'unrelated',Plate:'KEEP',SpotId:''}],...options});}
test('plate preflight searches all history, normalizes both sides, and names both records',()=>{
 const records=Array.from({length:140},(_,i)=>({...old,Id:'past'+i,Plate:'PAST'+i,CheckOut:'2026-11-27T08:00:00Z'}));records.push(car,old);
 const s=server({records});const before=JSON.stringify(s.rows);const state=JSON.parse(JSON.stringify(s.ctx.getSpotRegistrationState(2,'ax0000xa')));
 assert.deepEqual(state.Active,[{Id:'car',Plate:'АХ 0000 ХА',SpotName:'Tenth'},{Id:'old',Plate:'OLD',SpotName:'Second'}]);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,0);assert.equal(s.calls.lock,0);
});
test('same car same spot is one conflict and requires explicit confirmation',()=>{
 const s=server({records:[car]});const state=s.ctx.getSpotRegistrationState(10,'ax 0000 xa');assert.equal(state.Active.length,1);assert.equal(state.Active[0].Id,'car');assert.throws(()=>s.register({Plate:'AX0000XA',SpotId:10},[]),/SPOT_CONFLICT/);assert.equal(s.calls.insert,0);
 s.register({Plate:'AX0000XA',SpotId:10},['car']);assert.equal(s.calls.checkout,1);assert.equal(s.value('car','CheckOut').toISOString(),now);
});
test('an existing car moves to a free spot, or registers with no spot, only after confirming its previous parking',()=>{
 for(const SpotId of [2,null]){const s=server({records:[car]});assert.throws(()=>s.register({Plate:'ax 0000 xa',SpotId},[]),/SPOT_CONFLICT/);const result=s.register({Plate:'ax 0000 xa',SpotId},['car']);assert.equal(result.Plate,'AX0000XA');assert.equal(s.value(token,'SpotId'),SpotId??'');assert.equal(s.calls.checkout,1);assert.equal(s.calls.insert,1);assert.equal(s.value('car','CheckOut').toISOString(),now);}
 const empty=server({records:[]});empty.register({SpotId:null},[]);assert.equal(empty.calls.checkout,0);assert.equal(empty.value(token,'SpotId'),'');
});
test('two confirmed conflicts close once each, preserve history and unrelated rows, and share new arrival time',()=>{
 const s=combined();const previous=['car','old'].map(id=>s.record(id).slice());const neighbor=s.record('unrelated').slice();const result=JSON.parse(JSON.stringify(s.register({Plate:'ax0000xa'},['old','car'])));
 assert.deepEqual(result.Closed,[{Id:'old',CheckOut:now},{Id:'car',CheckOut:now}]);assert.equal(result.CheckIn,now);assert.equal(s.calls.checkout,2);assert.equal(s.calls.insert,1);assert.equal(s.calls.clock,1);assert.equal(s.calls.release,1);
 for(const [index,id] of ['car','old'].entries())for(let i=0;i<headers.length;i++)if(headers[i]!=='CheckOut')assert.equal(s.record(id)[i],previous[index][i]);assert.deepEqual(s.record('unrelated'),neighbor);assert.equal(s.value(token,'CheckOut'),'');assert.equal(s.value(token,'Plate'),'AX0000XA');
 const status=s.status(token,['car','old']);assert.deepEqual(status.Previous,[{Id:'car',Found:true,CheckOut:now},{Id:'old',Found:true,CheckOut:now}]);
});
test('multiple active normalized plates or target spots block preflight and write before any mutation',()=>{
 for(const records of [[car,{...car,Id:'car2',Plate:'ax0000xa',SpotId:2}],[car,old,{...old,Id:'old2'}]]){
  const s=server({records});const before=JSON.stringify(s.rows);assert.throws(()=>s.ctx.getSpotRegistrationState(2,'AX0000XA'),/SPOT_CONFLICT/);assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_CONFLICT/);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,0);assert.equal(s.calls.checkout,0);
 }
});
test('changed confirmation set, duplicate confirmations, and extra unrelated confirmations never write',()=>{
 for(const ids of [[],['old'],['car'],['car','old','extra'],['car','car'],['car','unrelated']]){
  const s=combined();const before=JSON.stringify(s.rows);assert.throws(()=>s.register({Plate:'AX0000XA'},ids),/SPOT_CONFLICT/);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,0);
 }
 const s=combined();s.rows.find(r=>r[headers.indexOf('Id')]==='car')[headers.indexOf('CheckOut')]='2026-11-28T08:00:00Z';assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_CONFLICT/);assert.equal(s.calls.insert,0);
});
test('same UUID and full confirmation set is idempotent; another set or another operator cannot close the replacement',()=>{
 const s=combined();const a=JSON.stringify(s.register({Plate:'AX0000XA'},['car','old']));const before=JSON.stringify(s.rows);assert.equal(JSON.stringify(s.register({Plate:'AX0000XA'},['car','old'])),a);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,2);
 for(const ids of [[],['old'],['car']])assert.throws(()=>s.register({Plate:'AX0000XA'},ids),/SPOT_CONFLICT/);
 assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old'],otherToken),/SPOT_CONFLICT/);assert.equal(s.value(token,'CheckOut'),'');assert.equal(s.calls.insert,1);
});
for(const failCheckout of [1,2])for(const failPhase of ['before','after'])test('safe compensation at departure '+failCheckout+' '+failPhase,()=>{
 const s=combined({failCheckout,failPhase});assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_ROLLED_BACK/);assert.equal(s.value('car','CheckOut'),'');assert.equal(s.value('old','CheckOut'),'');assert.equal(s.value(token,'Id'),undefined);assert.equal(s.calls.release,1);assert.equal(s.calls.insert,1);assert.equal(s.calls.newWrite,0);assert.ok(s.rows[1].every(v=>v===''));
});
test('new row failure after two departures restores both only when the staged row is completely blank',()=>{
 const s=combined({writeError:'before'});assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_ROLLED_BACK/);assert.equal(s.calls.checkout,2);assert.equal(s.calls.restore,2);assert.equal(s.value('car','CheckOut'),'');assert.equal(s.value('old','CheckOut'),'');assert.equal(s.calls.newWrite,1);
});
for(const writeError of ['partial','after'])test('uncertain new write after both departures never rolls back or retries: '+writeError,()=>{
 const s=combined({writeError});assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_UNCERTAIN/);assert.equal(s.calls.checkout,2);assert.equal(s.calls.restore,0);assert.equal(s.calls.newWrite,1);assert.equal(s.value('car','CheckOut').toISOString(),now);assert.equal(s.value('old','CheckOut').toISOString(),now);assert.equal(s.calls.release,1);
});
test('external modification to either prior record prevents all compensation; errors remain visible',()=>{
 const s=combined({writeError:'before',changeOldTime:true});assert.throws(()=>s.register({Plate:'AX0000XA'},['car','old']),/SPOT_UNCERTAIN/);assert.equal(s.calls.restore,0);assert.equal(s.value('old','CheckOut').toISOString(),'2026-11-28T10:00:00.000Z');assert.equal(s.value('car','CheckOut').toISOString(),now);
});
test('simultaneous second operator cannot enter while both conflicts are being closed',()=>{
 let attempts=0;const s=combined({onCheckout(ctx){attempts++;assert.throws(()=>ctx.registerParkingOnSpot({Plate:'AX0000XA',EmployeeId:1,SpotId:2},['car','old'],otherToken),/SPOT_CONFLICT/);}});s.register({Plate:'AX0000XA'},['car','old']);assert.equal(attempts,2);assert.equal(s.calls.insert,1);assert.equal(s.calls.checkout,2);assert.equal(s.calls.release,1);
});

test('malformed active spot keys and malformed confirmations are controlled conflicts, not silent free places',()=>{
 const s=server({records:[{...old,SpotId:'2'}]});assert.throws(()=>s.ctx.getSpotRegistrationState(2,'NEW'),/SPOT_CONFLICT/);assert.throws(()=>s.register(),/SPOT_CONFLICT/);assert.equal(s.calls.insert,0);
 for(const ids of [null,123,{},[' '],['old','old']]){const t=server();assert.throws(()=>t.register({},ids),/SPOT_CONFLICT/);assert.equal(t.calls.insert,0);}
});
