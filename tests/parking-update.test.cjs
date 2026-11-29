// Personal and vehicle data below are deliberately synthetic test fixtures.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
const editable=['Plate','SpotId','Tips','LastName','FirstName','MiddleName','Brand','Model','Room','Phones','Notes','StatedDuration'];
const protectedFields=['Id','CheckIn','CheckOut','CreatedBy','IsShared','VehiclePhotoFileId','CustomColumn'];
const headers=['Notes','CheckOut','Plate','Id','SpotId','CreatedBy','CheckIn','Tips','IsShared','Brand','FirstName','Model','LastName','Room','MiddleName','Phones','VehiclePhotoFileId','StatedDuration','CustomColumn'];
const old=()=>({Id:'target',Plate:'OLD',SpotId:10,Tips:50,LastName:'OldLast',FirstName:'OldFirst',MiddleName:'OldMiddle',Brand:'OldBrand',Model:'OldModel',Room:'OldRoom',Phones:'OldPhone',Notes:'OldNote',StatedDuration:'1:00',CheckIn:new Date('2026-11-25T08:00:00Z'),CheckOut:new Date('2026-11-25T09:00:00Z'),CreatedBy:77,IsShared:true,VehiclePhotoFileId:'photo-id',CustomColumn:'=UNCHANGED_FORMULA()'});
const payload=extra=>({Id:'target',Plate:'ах 0000 ха',SpotId:2,Tips:0,FullName:'  Last   First Middle ',StatedDuration:'0:30',Brand:'Brand',Model:'Model',Room:'101',Phones:'00123',Notes:'Note',...extra});
function server(options={}){
 const h=options.headers??headers;const records=options.records??[old()];const rows=[h,...records.map(record=>h.map(field=>record[field]??''))];
 let held=false;const calls={writes:[],ranges:0,release:0,flush:0,uuid:0};
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,Utilities:{getUuid(){calls.uuid++;throw Error('Update must not allocate UUID');}},LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);if(options.lockError)throw Error('PRIVATE');if(options.busy)return false;held=true;return true;},releaseLock(){assert.equal(held,true);held=false;calls.release++;}})},SpreadsheetApp:{openById(){if(options.openError)throw Error('PRIVATE');return{getSheetByName(name){
  if(name==='ParkingSpots'){if(options.spotError)throw Error('PRIVATE');return{getDataRange:()=>({getValues:()=>[['Id','Name'],[2,'Second'],[10,'Tenth']]})};}
  assert.equal(name,'Parkings');if(options.noSheet)return null;return{
   getDataRange(){assert.equal(held,true);return{getValues(){if(options.readError)throw Error('PRIVATE');return rows.map(row=>row.slice());}};},
   insertRowAfter(){throw Error('Update must never insert a row');},appendRow(){throw Error('Update must never append a row');},deleteRow(){throw Error('Update must never delete a row');},
   getRange(row,col,height,width){assert.equal(held,true);calls.ranges++;assert.equal(height,1);assert.equal(width,1);assert.ok(row>1);assert.ok(editable.includes(h[col-1]),'Protected cell requested: '+h[col-1]);
    if(options.rangeError===calls.ranges)throw Error('PRIVATE');return{
     setValues(){throw Error('Update must not overwrite a full row');},
     setValue(value){assert.equal(held,true);const n=calls.writes.length+1;if(options.writeBefore===n)throw Error('PRIVATE');
      calls.writes.push({row,col,field:h[col-1],value});rows[row-1][col-1]=value;if(options.writeAfter===n)throw Error('PRIVATE');
     }
    };
   }
  };
 }};},flush(){assert.equal(held,true);calls.flush++;if(options.flushError)throw Error('PRIVATE');}}});
 vm.runInContext(code,ctx);return{ctx,rows,calls,held:()=>held,update:value=>ctx.updateParking(value),record(index=1){return Object.fromEntries(h.map((field,col)=>[field,rows[index][col]]));}};
}
test('update global wrapper normalizes, updates every editable column and returns a JSON-safe result',()=>{
 const s=server();const original=s.record();const result=s.update(payload());assert.deepEqual(JSON.parse(JSON.stringify(result)),{Id:'target',Plate:'AX0000XA',Updated:true});
 const expected={Plate:'AX0000XA',SpotId:2,Tips:0,LastName:'Last',FirstName:'First',MiddleName:'Middle',Brand:'Brand',Model:'Model',Room:'101',Phones:'00123',Notes:'Note',StatedDuration:'0:30'};
 for(const [field,value]of Object.entries(expected))assert.equal(s.record()[field],value);
 for(const field of protectedFields)assert.equal(s.record()[field],original[field]);
 assert.equal(s.rows.length,2);assert.equal(s.calls.uuid,0);assert.equal(s.calls.writes.length,editable.length);assert.equal(s.calls.ranges,editable.length);assert.equal(s.calls.flush,1);assert.equal(s.calls.release,1);assert.equal(s.held(),false);
 assert.match(code,/function updateParking\(payload\) \{ return ParkingGasHandlers.updateParking\(payload\); \}/);
});
test('explicit empty values clear every optional column, never service values',()=>{
 const s=server();const before=s.record();s.update(payload({SpotId:null,Tips:null,FullName:'',Brand:'',Model:'',Room:'',Phones:'',Notes:'',StatedDuration:''}));
 for(const field of editable.filter(f=>f!=='Plate'))assert.equal(s.record()[field],'');for(const field of protectedFields)assert.equal(s.record()[field],before[field]);
});
test('Tips zero, integer, fractional and empty values retain numeric/blank semantics',()=>{
 for(const [Tips,expected]of [[0,0],[50,50],[12.75,12.75],[null,''],['','']]){const s=server();s.update(payload({Tips}));assert.equal(s.record().Tips,expected);if(expected!=='')assert.equal(typeof s.record().Tips,'number');}
});
test('invalid values for every editable input fail before any writes',()=>{
 const cases=[{Plate:''},{Plate:' \t '},{Plate:123},{SpotId:999},{SpotId:'Second'},{SpotId:'2'},{SpotId:1.5},{Tips:-1},{Tips:NaN},{Tips:Infinity},{Tips:'abc'},{Tips:'12'},{FullName:'One Two Three Four'},{FullName:42},
 ...['Brand','Model','Room','Phones','Notes','StatedDuration'].flatMap(field=>[{[field]:12},{[field]:null},{[field]:{}}])];
 for(const extra of cases){const s=server();const before=JSON.stringify(s.rows);assert.throws(()=>s.update(payload(extra)));assert.equal(s.calls.writes.length,0);assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.uuid,0);}
});
test('missing, malformed or unknown Id and duplicate rows return controlled errors',()=>{
 for(const value of [undefined,null,[],{},payload({Id:''}),payload({Id:'  '}),payload({Id:123})]){const s=server();assert.throws(()=>s.update(value),/ідентифікатор/);assert.equal(s.calls.writes.length,0);}
 const missing=server();assert.throws(()=>missing.update(payload({Id:'absent'})),/не знайдено/);assert.equal(missing.calls.release,1);
 const duplicate=server({records:[old(),old()]});assert.throws(()=>duplicate.update(payload()),/дублюється/);assert.equal(duplicate.calls.writes.length,0);assert.equal(duplicate.calls.release,1);
 const empty=server({records:[]});assert.throws(()=>empty.update(payload()),/не знайдено/);assert.equal(empty.rows.length,1);
});
test('target is found by stable Id after row position changes; neighboring rows remain intact',()=>{
 const first={...old(),Id:'first',Plate:'FIRST'};const last={...old(),Id:'last',Plate:'LAST'};const s=server({records:[first,old(),last]});const before=JSON.stringify([s.rows[0],s.rows[1],s.rows[3]]);
 s.update(payload({Id:' target '}));assert.ok(s.calls.writes.every(write=>write.row===3));assert.equal(JSON.stringify([s.rows[0],s.rows[1],s.rows[3]]),before);assert.equal(s.rows.length,4);
});
test('protected/unknown payload keys and incomplete replacement requests are rejected',()=>{
 for(const field of ['CheckIn','CheckOut','CreatedBy','IsShared','VehiclePhotoFileId','UpdatedAt','EmployeeId','LastName','CustomColumn','Anything']){const s=server();assert.throws(()=>s.update(payload({[field]:'forged'})),/недозволені/);assert.equal(s.calls.writes.length,0);}
 for(const field of Object.keys(payload()).filter(field=>field!=='Id')){const s=server();const value=payload();delete value[field];assert.throws(()=>s.update(value),/всі редаговані/);assert.equal(s.calls.writes.length,0);}
});
test('all headers are validated and every target range is prepared before writing',()=>{
 for(const field of ['Id',...editable]){const s=server({headers:headers.filter(h=>h!==field)});assert.throws(()=>s.update(payload()),/стовпець/);assert.equal(s.calls.writes.length,0);assert.equal(s.calls.release,1);}
 const duplicate=server({headers:[...headers,'Notes']});assert.throws(()=>duplicate.update(payload()),/дублюватися/);assert.equal(duplicate.calls.writes.length,0);
 const s=server({rangeError:4});assert.throws(()=>s.update(payload()),e=>/підготувати/.test(e.message)&&!/PRIVATE/.test(e.message));assert.equal(s.calls.writes.length,0);assert.equal(s.calls.release,1);
});
test('formula-like user strings are escaped only in editable cells',()=>{
 const s=server();const fields=Object.fromEntries(['Brand','Model','Room','Phones','Notes','StatedDuration'].map(field=>[field,'=1+1']));s.update(payload({...fields,Plate:'=1+1',FullName:'=1+1 =2+2 =3+3'}));
 for(const field of ['Plate',...Object.keys(fields)])assert.equal(s.record()[field],"'=1+1");assert.equal(s.record().FirstName,"'=2+2");assert.equal(s.record().MiddleName,"'=3+3");assert.equal(s.record().CustomColumn,'=UNCHANGED_FORMULA()');
});
test('busy locks, sheet/read and directory failures return safe messages without writing',()=>{
 for(const options of [{busy:true},{lockError:true},{openError:true},{readError:true},{noSheet:true},{spotError:true}]){const s=server(options);assert.throws(()=>s.update(payload()),e=>!/PRIVATE/.test(e.message));assert.equal(s.calls.writes.length,0);assert.equal(s.held(),false);}
});
test('write and flush failures warn about partial updates, release locks and never touch protected fields',()=>{
 for(const options of [{writeBefore:1},{writeBefore:4},{writeAfter:4},{flushError:true}]){
  const s=server(options);const before=s.record();assert.throws(()=>s.update(payload()),e=>/Частину полів могло бути змінено/.test(e.message)&&!/PRIVATE/.test(e.message));
  for(const field of protectedFields)assert.equal(s.record()[field],before[field]);assert.equal(s.rows.length,2);assert.equal(s.calls.release,1);assert.equal(s.held(),false);
  if(options.writeBefore===4)assert.equal(s.calls.writes.length,3);if(options.writeAfter===4)assert.equal(s.calls.writes.length,4);
 }
});
