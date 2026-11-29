// Personal and vehicle data below are deliberately synthetic test fixtures.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
const headers=['Notes','SpotId','CheckOut','Plate','Id','CreatedBy','CheckIn','IsShared','MiddleName','LastName','FirstName','Brand','Model','Room','Phones','StatedDuration','Tips','VehiclePhotoFileId'];
const oldRow=['old note',2,'','OLD','old-id',1,'2026-11-24T08:00:00Z',false,'OldMiddle','OldLast','OldFirst','OldBrand','OldModel',12,'012345',3,100,'old-photo'];
function server(options={}){
 const h=options.headers??headers;const rows=[h,...(options.rows??[oldRow]).map(row=>row.slice())];
 const spots=options.spots??[['Id','Name'],[2,'Second'],[10,'Tenth']];
 let held=false,seq=0;const calls={insert:0,write:0,release:0,flush:0};
 const sheet={getLastColumn:()=>h.length,getLastRow:()=>rows.length,
  getDataRange:()=>({getValues:()=>rows,getDisplayValues:()=>rows.map(r=>r.map((v,i)=>h[i]==='StatedDuration'&&options.durationDisplay!==undefined?options.durationDisplay:String(v??'')))}),
  insertRowAfter(index){assert.equal(held,true);assert.equal(index,1);calls.insert++;
   if(options.insertError==='before')throw Error('PRIVATE');
   rows.splice(index,0,h.map(()=>''));if(options.insertError==='after')throw Error('PRIVATE');
  },
  getRange(row,col,height,width){return{
   getValues:()=>rows.slice(row-1,row-1+height).map(r=>r.slice(col-1,col-1+width)),
   getDisplayValue:()=>headers[col-1]==='StatedDuration'&&options.durationDisplay!==undefined?options.durationDisplay:String(rows[row-1][col-1]??''),
   setValues(values){assert.equal(held,true);assert.equal(row,2);calls.write++;
    if(options.writeError==='before')throw Error('PRIVATE');
    values.forEach((r,i)=>r.forEach((v,j)=>{rows[row-1+i][col-1+j]=v;}));
    if(options.writeError==='after')throw Error('PRIVATE');
   }
  };}
 };
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,console:{info(){},error(){}},Utilities:{getUuid:()=>options.uuid??'new-id-'+(++seq)},
  LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);if(options.busy)return false;held=true;return true;},releaseLock(){held=false;calls.release++;}})},
  SpreadsheetApp:{openById(){return{getSheetByName(name){if(name==='Parkings')return sheet;if(name==='Employees')return{getDataRange:()=>({getValues:()=>[['Id','Name','Role','IsActive'],[1,'Employee','attendant',true]]})};assert.equal(name,'ParkingSpots');if(options.spotsError)throw Error('PRIVATE');return{getDataRange:()=>({getValues:()=>spots})};}};},
   flush(){assert.equal(held,true);calls.flush++;if(options.flushError)throw Error('PRIVATE');}}
 });
 vm.runInContext(code,ctx);return{rows,calls,ctx,create:(extra={})=>ctx.createParking({Plate:'NEW',EmployeeId:1,...extra})};
}
test('valid spot stores numeric key in reordered columns and inserts row 2 preserving prior rows',()=>{
 const s=server();const before=JSON.stringify(s.rows);const result=s.create({SpotId:10});
 assert.equal(s.rows.length,3);assert.equal(s.rows[1][headers.indexOf('SpotId')],10);
 assert.equal(typeof s.rows[1][1],'number');assert.equal(s.rows[1][4],result.Id);
 assert.equal(s.rows[1][2],'');assert.equal(s.rows[1][0],'');assert.equal(s.rows[1][7],false);
 assert.equal(JSON.stringify([s.rows[0],s.rows[2]]),before);assert.equal(s.calls.release,1);
});
test('missing, null and blank SpotId leave an empty cell without requiring the directory',()=>{
 for(const payload of [{},{SpotId:null},{SpotId:''},{SpotId:undefined}]){
  const s=server({spotsError:true,rows:[]});s.create(payload);assert.equal(s.rows[1][1],'');assert.equal(s.rows.length,2);
 }
});
test('invalid or unknown SpotId fails before insertion or writing',()=>{
 for(const SpotId of [999,'10',2.5,NaN,true,'Tenth']){
  const s=server();assert.throws(()=>s.create({SpotId}),/паркомісце/);assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);
 }
 const s=server({spotsError:true});assert.throws(()=>s.create({SpotId:2}),e=>!/PRIVATE/.test(e.message));assert.equal(s.calls.insert,0);
});
test('sequential creates use UUIDs independent of row positions and preserve all older records',()=>{
 const s=server({rows:[]});const a=s.create({SpotId:2});const b=s.create({SpotId:null,Plate:'SECOND'});const c=s.create({SpotId:10,Plate:'THIRD'});
 assert.equal(new Set([a.Id,b.Id,c.Id]).size,3);assert.deepEqual(s.rows.slice(1).map(row=>row[4]),[c.Id,b.Id,a.Id]);
 assert.equal(s.calls.release,3);assert.equal(s.ctx.getRecentParkings().length,3);
 const found=s.ctx.searchParkings('SECOND');assert.equal(found.records.length,1);assert.equal(found.records[0].Id,b.Id);
 assert.equal(found.records[0].CheckOut,'');
});
test('UUID collision rejects before row insertion while holding and releasing the lock',()=>{
 const s=server({uuid:'old-id'});assert.throws(()=>s.create(),/Конфлікт/);assert.equal(s.calls.insert,0);assert.equal(s.calls.release,1);
});
test('missing or duplicate SpotId header rejects without inserting',()=>{
 for(const h of [headers.filter(h=>h!=='SpotId'),[...headers,'SpotId']]){
  const s=server({headers:h,rows:[]});assert.throws(()=>s.create(),/стовпець|дублюватися/);assert.equal(s.calls.insert,0);assert.equal(s.calls.release,1);
 }
});
test('busy lock rejects without mutations',()=>{
 const s=server({busy:true});assert.throws(()=>s.create(),/зайнята/);assert.equal(s.calls.insert,0);assert.equal(s.calls.release,0);
});
test('insertion, write and flush failures preserve old records and never delete an inserted row',()=>{
 for(const options of [{insertError:'before'},{insertError:'after'},{writeError:'before'},{writeError:'after'},{flushError:true}]){
  const s=server(options);const old=JSON.stringify(s.rows[1]);
  assert.throws(()=>s.create({SpotId:2}),e=>/Перевірте журнал/.test(e.message)&&!/PRIVATE/.test(e.message));
  assert.equal(JSON.stringify(s.rows[s.rows.length-1]),old);assert.equal(s.calls.release,1);
  assert.equal(s.rows.length,options.insertError==='before'?2:3);
  if(options.writeError==='before'||options.insertError==='after')assert.ok(s.rows[1].every(v=>v===''));
  if(options.writeError==='after'||options.flushError)assert.equal(s.ctx.getRecentParkings().length,2);
 }
});

for(const [FullName,expected] of [
 ['Тестенко Зразок Прикладович',['Тестенко','Зразок','Прикладович']],
 ['Тестенко Зразок',['Тестенко','Зразок','']],
 ['Тестенко',['Тестенко','','']],
 ['', ['','','']],
 [' \t\n ',['','','']],
 ['  Тестенко\t Зразок\nПрикладович\u00a0 ',['Тестенко','Зразок','Прикладович']],
 [undefined,['','','']],
 ["О’Тест Зразок-Тест",["О’Тест","Зразок-Тест",'']]
])test('server splits optional FullName: '+JSON.stringify(FullName),()=>{
 const s=server();const before=JSON.stringify(s.rows);const result=s.create({FullName,SpotId:10});
 assert.deepEqual(['LastName','FirstName','MiddleName'].map(k=>s.rows[1][headers.indexOf(k)]),expected);
 assert.equal(s.rows[1][1],10);assert.equal(s.rows[1][4],result.Id);assert.equal(JSON.stringify([s.rows[0],s.rows[2]]),before);
 assert.equal(s.ctx.searchParkings('NEW').records[0].Id,result.Id);
 assert.equal(s.ctx.getRecentParkings()[0].Id,result.Id);
 assert.equal('FullName' in result,false);assert.equal(s.ctx.getRecentParkings()[0].LastName,expected[0]);
});
test('more than three words or nontext FullName rejects before inserting a row',()=>{
 for(const FullName of ['Один Два Три Чотири',null,42,{},['Name']]){
  const s=server();const before=JSON.stringify(s.rows);assert.throws(()=>s.create({FullName}),/не більше трьох слів|ПІБ має бути/);
  assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);assert.equal(JSON.stringify(s.rows),before);
 }
});
test('all name headers are required and duplicates reject before insertion',()=>{
 for(const field of ['LastName','FirstName','MiddleName'])for(const h of [headers.filter(k=>k!==field),[...headers,field]]){
  const s=server({headers:h,rows:[]});assert.throws(()=>s.create({FullName:'Name'}),/стовпець|дублюватися/);assert.equal(s.calls.insert,0);
 }
});
test('formula-like name tokens are written as literal text',()=>{
 const s=server();s.create({FullName:'=1+1 First Middle'});assert.equal(s.rows[1][headers.indexOf('LastName')],"'=1+1");
});

const copyFields=['Plate','SpotId','Brand','Model','LastName','FirstName','MiddleName','Room','Phones','Notes','StatedDuration'];
test('getParkingById whitelists fields, serializes numeric optional cells, and never writes or copies identity',()=>{
 const s=server();const before=JSON.stringify(s.rows);const result=s.ctx.getParkingById(' old-id ');
 assert.deepEqual(Object.keys(result).sort(),copyFields.sort());
 assert.equal(result.Plate,'OLD');assert.equal(result.SpotId,2);assert.equal(result.LastName,'OldLast');
 assert.equal(result.Room,'12');assert.equal(result.StatedDuration,'3');assert.equal(result.Phones,'012345');
 assert.deepEqual(JSON.parse(JSON.stringify(result)),{...result});assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);assert.equal(JSON.stringify(s.rows),before);
});
test('getParkingById finds stable ID after row shifts; missing, duplicate or invalid IDs reject safely',()=>{
 const s=server();s.create({Plate:'OTHER'});assert.equal(s.ctx.getParkingById('old-id').Plate,'OLD');
 for(const id of ['', '  ',null,123,undefined])assert.throws(()=>s.ctx.getParkingById(id),/ідентифікатор/);
 assert.throws(()=>s.ctx.getParkingById('missing'),/не знайдено/);
 const duplicate=server({rows:[oldRow,oldRow]});assert.throws(()=>duplicate.ctx.getParkingById('old-id'),/дублюється/);
});
test('empty optional cells become strings or null, never undefined or Date',()=>{
 const row=headers.map(()=> '');row[headers.indexOf('Id')]='old-id';row[headers.indexOf('Plate')]='OLD';
 const s=server({rows:[row]});const dto=s.ctx.getParkingById('old-id');assert.equal(dto.SpotId,null);
 for(const field of copyFields.filter(f=>!['Plate','SpotId'].includes(f)))assert.equal(dto[field],'');
 row[headers.indexOf('Room')]=new Date();assert.throws(()=>server({rows:[row]}).ctx.getParkingById('old-id'),/Некоректні дані/);
});
test('copy, edit and create preserves old row, inserts a new UUID and writes all editable fields',()=>{
 const s=server();const before=JSON.stringify(s.rows[1]);const dto=s.ctx.getParkingById('old-id');
 const result=s.create({...dto,FullName:[dto.LastName,dto.FirstName,dto.MiddleName].join(' '),EmployeeId:1,
  Plate:'ax 123',SpotId:10,Brand:'NewBrand',Model:'NewModel',Room:'Room2',Phones:'00123',Notes:'Edited',StatedDuration:'2 hours',
  Id:'old-id',CheckOut:'forged',CreatedBy:999,IsShared:true,VehiclePhotoFileId:'forged'});
 assert.notEqual(result.Id,'old-id');assert.equal(result.Plate,'AX123');assert.equal(JSON.stringify(s.rows[2]),before);
 const expected={Brand:'NewBrand',Model:'NewModel',Room:'Room2',Phones:'00123',Notes:'Edited',StatedDuration:'2 hours',SpotId:10,LastName:'OldLast',FirstName:'OldFirst',MiddleName:'OldMiddle',CheckOut:'',Tips:'',VehiclePhotoFileId:'',IsShared:false,CreatedBy:1};
 for(const [field,value]of Object.entries(expected))assert.equal(s.rows[1][headers.indexOf(field)],value);
 assert.equal(s.ctx.searchParkings('AX123').records[0].Id,result.Id);
});
test('extra fields validate types and escape formula input as literal text',()=>{
 for(const field of ['Brand','Model','Room','Phones','Notes','StatedDuration']){
  const s=server();assert.throws(()=>s.create({[field]:123}),/текстовими/);assert.equal(s.calls.insert,0);
  s.create({[field]:' =1+1 '});assert.equal(s.rows[1][headers.indexOf(field)],"'=1+1");
 }
});
test('prefill validates every required header and rejects invalid SpotId',()=>{
 for(const field of ['Id',...copyFields]){
  const h=headers.filter(k=>k!==field);const s=server({headers:h,rows:[]});assert.throws(()=>s.ctx.getParkingById('old-id'),/стовпець/);
 }
 const row=oldRow.slice();row[headers.indexOf('SpotId')]='name';assert.throws(()=>server({rows:[row]}).ctx.getParkingById('old-id'),/паркомісце/);
});

for(const [Tips,expected] of [[undefined,''],[null,''],['',''],[0,0],[50,50],[12.75,12.75]])test('Tips stores numeric value or blank: '+String(Tips),()=>{
 const s=server();const old=JSON.stringify(s.rows[1]);s.create({Tips});
 assert.equal(s.rows[1][headers.indexOf('Tips')],expected);assert.equal(JSON.stringify(s.rows[2]),old);
 if(expected!=='')assert.equal(typeof s.rows[1][headers.indexOf('Tips')],'number');
});
test('negative, nonfinite, textual or nonnumeric Tips reject before insertion',()=>{
 for(const Tips of [-1,-0.01,NaN,Infinity,-Infinity,'abc','12',{},true]){
  const s=server();assert.throws(()=>s.create({Tips}),/Чайові мають бути/);assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);
 }
});
test('Tips header must be present and unique',()=>{
 for(const h of [headers.filter(k=>k!=='Tips'),[...headers,'Tips']]){
  const s=server({headers:h,rows:[]});assert.throws(()=>s.create({Tips:0}),/стовпець|дублюватися/);assert.equal(s.calls.insert,0);
 }
});
test('old tips are excluded from prefill and a new copied registration has blank tips',()=>{
 const departed=oldRow.slice();departed[headers.indexOf('CheckOut')]='2026-11-25T08:00:00Z';
 const s=server({rows:[departed]});const dto=s.ctx.getParkingById('old-id');assert.equal('Tips' in dto,false);
 s.create({...dto,FullName:'Name'});assert.equal(s.rows[1][headers.indexOf('Tips')],'');assert.equal(s.rows[2][headers.indexOf('Tips')],100);
});
test('Room is available as a string in recent and search DTOs',()=>{
 const s=server();assert.equal(s.ctx.getRecentParkings()[0].Room,'12');assert.equal(s.ctx.searchParkings('OLD').records[0].Room,'12');
 s.create({Room:'  A-12  ',Tips:0});assert.equal(s.ctx.getRecentParkings()[0].Room,'A-12');
 assert.equal(s.ctx.searchParkings('NEW').records[0].Room,'A-12');
});

test('edit DTO is read-only, includes Id/Tips and leaves creation prefill contract unchanged',()=>{
 const s=server();const before=JSON.stringify(s.rows);const edit=s.ctx.getParkingForEdit(' old-id ');const prefill=s.ctx.getParkingById('old-id');
 assert.equal(edit.Id,'old-id');assert.equal(edit.Tips,100);assert.equal(edit.SpotId,2);assert.equal(edit.Room,'12');
 assert.deepEqual(Object.keys(edit).sort(),[...copyFields,'Id','Tips'].sort());assert.equal('Id' in prefill,false);assert.equal('Tips' in prefill,false);
 assert.deepEqual(JSON.parse(JSON.stringify(edit)),{...edit});assert.equal(JSON.stringify(s.rows),before);assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);assert.equal(s.calls.flush,0);assert.equal(s.calls.release,0);
});
test('edit DTO supports zero Tips and empty nullable/text fields',()=>{
 for(const Tips of [0,'',null,undefined]){
  const row=headers.map(()=> '');row[headers.indexOf('Id')]='test-id';row[headers.indexOf('Plate')]='TEST';row[headers.indexOf('Tips')]=Tips;
  const dto=server({rows:[row]}).ctx.getParkingForEdit('test-id');assert.equal(dto.Tips,Tips===0?0:null);assert.equal(dto.SpotId,null);
  for(const field of copyFields.filter(field=>!['Plate','SpotId'].includes(field)))assert.equal(dto[field],'');
 }
});
test('edit duration Date becomes displayed 0:30 and no Date/service fields leave the API',()=>{
 const row=oldRow.slice();row[headers.indexOf('StatedDuration')]=new Date('1899-12-30T00:30:00Z');
 const dto=server({rows:[row],durationDisplay:'0:30'}).ctx.getParkingForEdit('old-id');assert.equal(dto.StatedDuration,'0:30');
 for(const field of ['CheckIn','CheckOut','CreatedBy','IsShared','VehiclePhotoFileId'])assert.equal(field in dto,false);
 assert.ok(Object.values(dto).every(value=>Object.prototype.toString.call(value)!=='[object Date]'));
});
test('edit reader validates Id, duplicate/missing rows, Tips header and invalid Tips without changing prefill',()=>{
 for(const id of ['', '  ',null,1,undefined])assert.throws(()=>server().ctx.getParkingForEdit(id),/ідентифікатор/);
 assert.throws(()=>server().ctx.getParkingForEdit('missing'),/не знайдено/);assert.throws(()=>server({rows:[oldRow,oldRow]}).ctx.getParkingForEdit('old-id'),/дублюється/);
 for(const h of [headers.filter(h=>h!=='Tips'),[...headers,'Tips']])assert.throws(()=>server({headers:h,rows:[]}).ctx.getParkingForEdit('old-id'),/стовпець|дублюватися/);
 for(const Tips of [-1,Infinity,'12',new Date()]){const row=oldRow.slice();row[headers.indexOf('Tips')]=Tips;const s=server({rows:[row]});assert.throws(()=>s.ctx.getParkingForEdit('old-id'),/чайові/);assert.equal(s.ctx.getParkingById('old-id').Plate,'OLD');assert.equal(s.calls.write,0);}
});

test('legacy create cannot bypass normalized vehicle conflict even without a selected spot',()=>{
 const s=server();assert.throws(()=>s.create({Plate:' o l d ',SpotId:null}),/SPOT_CONFLICT/);assert.equal(s.calls.insert,0);assert.equal(s.calls.write,0);assert.equal(s.calls.release,1);
});
