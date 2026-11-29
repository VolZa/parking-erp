// Personal and vehicle data below are deliberately synthetic test fixtures.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');const headers=['Tips','Id','Plate','CheckIn','Room','CheckOut','CreatedBy','SpotId','CustomColumn'];const timestamp='2026-11-26T10:12:34.567Z';
const record=extra=>({Id:'target',Plate:'AA0000BB',CheckIn:'2026-11-25T08:00:00Z',CheckOut:'',Tips:0,SpotId:140,CreatedBy:7,Room:'701',CustomColumn:'=UNTOUCHED()',...extra});
function server(options={}){
 const h=options.headers??headers;const rows=[h,...(options.records??[record(),record({Id:'neighbor',Plate:'BB'})]).map(r=>h.map(f=>Object.hasOwn(r,f)?r[f]:''))];let held=false;const calls={lock:0,release:0,writes:[],reads:[],flush:0,clock:0};
 class Clock extends Date{constructor(...args){if(args.length)super(...args);else {super(timestamp);assert.equal(held,true);calls.clock++;}}}
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,Date:Clock,LockService:{getScriptLock:()=>({tryLock(){calls.lock++;if(options.lockError)throw Error('PRIVATE');if(options.busy)return false;held=true;return true;},releaseLock(){assert.equal(held,true);held=false;calls.release++;}})},SpreadsheetApp:{openById(){if(options.openError)throw Error('PRIVATE');return{getSheetByName(name){assert.equal(name,'Parkings');if(options.noSheet)return null;return{getDataRange(){assert.equal(held,true);return{getValues(){if(options.readError)throw Error('PRIVATE');return rows.map(row=>row.slice());}};},getRange(row,col,height,width){assert.equal(held,true);assert.equal(height,1);assert.equal(width,1);assert.ok(['Id','CheckOut'].includes(h[col-1]));if(options.rangeError)throw Error('PRIVATE');return{getValue(){calls.reads.push(h[col-1]);if(h[col-1]==='Id'&&options.idChanged)return 'moved';if(h[col-1]==='CheckOut'&&options.recheckValue!==undefined)rows[row-1][col-1]=options.recheckValue;return rows[row-1][col-1];},setValue(value){assert.equal(held,true);assert.equal(h[col-1],'CheckOut');assert.equal(value.toISOString(),timestamp);if(options.writeBefore)throw Error('PRIVATE');calls.writes.push({row,col,value});rows[row-1][col-1]=value;if(options.writeAfter)throw Error('PRIVATE');},setValues(){throw Error('Never overwrite row');}};},insertRowAfter(){throw Error('Never insert');},appendRow(){throw Error('Never append');},deleteRow(){throw Error('Never delete');}};}};},flush(){assert.equal(held,true);calls.flush++;if(options.flushError)throw Error('PRIVATE');}},Utilities:{getUuid(){throw Error('Never allocate UUID');}}});vm.runInContext(code,ctx);return{rows,calls,checkout:id=>ctx.checkoutParking(id),held:()=>held};
}

test('global checkout writes only departure Date at server time and serializes ISO under lock',()=>{
 const s=server();const before=s.rows.map(r=>r.slice());const result=s.checkout(' target ');assert.deepEqual(JSON.parse(JSON.stringify(result)),{Id:'target',CheckOut:timestamp});assert.equal(s.calls.writes.length,1);assert.equal(s.calls.clock,1);assert.equal(s.calls.writes[0].row,2);assert.equal(s.calls.writes[0].col,headers.indexOf('CheckOut')+1);assert.equal(Object.prototype.toString.call(s.calls.writes[0].value),'[object Date]');assert.deepEqual(s.calls.reads,['Id','CheckOut']);assert.equal(s.calls.flush,1);assert.equal(s.calls.release,1);assert.equal(s.held(),false);assert.equal(s.rows.length,before.length);for(let r=0;r<s.rows.length;r++)for(let c=0;c<headers.length;c++)if(r!==1||headers[c]!=='CheckOut')assert.equal(s.rows[r][c],before[r][c]);assert.match(code,/function checkoutParking\(id\) \{ return ParkingGasHandlers.checkoutParking\(id\); \}/);
});

test('repeat checkout rejects without overwriting the original timestamp',()=>{const s=server();s.checkout('target');const first=s.rows[1][headers.indexOf('CheckOut')];assert.throws(()=>s.checkout('target'),/оформлено раніше/);assert.equal(s.rows[1][headers.indexOf('CheckOut')],first);assert.equal(s.calls.writes.length,1);assert.equal(s.calls.clock,1);assert.equal(s.calls.release,2);});

test('invalid, missing and duplicated stable IDs fail safely without writes',()=>{
 for(const id of ['', ' ',null,undefined,123,{},[]]){const s=server();assert.throws(()=>s.checkout(id),/ідентифікатор/);assert.equal(s.calls.lock,0);assert.equal(s.calls.writes.length,0);}
 for(const options of [{records:[]},{records:[record(),record()]}]){const s=server(options);assert.throws(()=>s.checkout('target'),/не знайдено|дублюється/);assert.equal(s.calls.writes.length,0);assert.equal(s.calls.release,1);}
});

test('row shifts are resolved by Id, not a permanent row number',()=>{const s=server({records:[record({Id:'neighbor'}),record()]});s.checkout('target');assert.equal(s.calls.writes[0].row,3);assert.equal(s.rows[1][headers.indexOf('CheckOut')],'');});

test('nonempty departure and a departure filled during recheck never get overwritten',()=>{
 for(const value of [timestamp,' ',0,'bad date']){const s=server({records:[record({CheckOut:value})]});assert.throws(()=>s.checkout('target'),/оформлено раніше/);assert.equal(s.calls.writes.length,0);assert.equal(s.calls.clock,0);}
 const s=server({recheckValue:timestamp});assert.throws(()=>s.checkout('target'),/оформлено раніше/);assert.equal(s.calls.writes.length,0);assert.equal(s.rows[1][headers.indexOf('CheckOut')],timestamp);assert.equal(s.calls.release,1);
 const moved=server({idChanged:true});assert.throws(()=>moved.checkout('target'),/змінився/);assert.equal(moved.calls.writes.length,0);
});

test('blank nullable departures are accepted and required headers are validated before any writes',()=>{
 for(const CheckOut of ['',null,undefined]){const s=server({records:[record({CheckOut})]});assert.equal(s.checkout('target').CheckOut,timestamp);}
 for(const h of [headers.filter(h=>h!=='Id'),headers.filter(h=>h!=='CheckOut'),[...headers,'CheckOut']]){const s=server({headers:h});assert.throws(()=>s.checkout('target'),/стовпець|дублюватися/);assert.equal(s.calls.writes.length,0);assert.equal(s.calls.release,1);}
});

test('lock and read failures expose safe errors, release acquired lock and leave rows untouched',()=>{
 for(const options of [{busy:true},{lockError:true},{noSheet:true},{readError:true},{openError:true},{rangeError:true}]){const s=server(options);const before=JSON.stringify(s.rows);assert.throws(()=>s.checkout('target'),e=>!/PRIVATE/.test(e.message));assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.writes.length,0);assert.equal(s.held(),false);assert.equal(s.calls.release,options.busy||options.lockError?0:1);}
});

test('write/flush failure warns that departure may have executed, never rolls back and allows no second write',()=>{
 for(const options of [{writeBefore:true},{writeAfter:true},{flushError:true}]){const s=server(options);assert.throws(()=>s.checkout('target'),e=>/могла виконатися/.test(e.message)&&!/PRIVATE/.test(e.message));assert.equal(s.calls.release,1);assert.equal(s.rows.length,3);if(!options.writeBefore){assert.throws(()=>s.checkout('target'),/оформлено раніше/);assert.equal(s.calls.writes.length,1);}}
});
