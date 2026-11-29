// Personal and vehicle data below are deliberately synthetic test fixtures.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
const fields=['Plate','SpotId','Tips','StatedDuration','Brand','Model','FullName','Room','Phones','Notes'];
const headers=['Id','Plate','CheckIn','SpotId','Tips','StatedDuration','Brand','Model','LastName','FirstName','MiddleName','Room','Phones','Notes'];
function row(id,minute,extra={}){const values={Id:id,Plate:'АХ 0000 ХА',CheckIn:new Date(Date.UTC(2026,10,25)+minute*60000).toISOString(),...extra};return headers.map(field=>values[field]??'');}
function server(data=[],options={}){
 const h=options.headers??headers;let reads=0,displayReads=0;const spots=options.spots??[['Id','Name'],...Array.from({length:30},(_,i)=>[i,'Spot '+i])];
 const original=JSON.stringify(data);const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,SpreadsheetApp:{openById(){if(options.error)throw Error('PRIVATE');return{getSheetByName(name){if(name==='ParkingSpots')return{getDataRange:()=>({getValues:()=>spots})};assert.equal(name,'Parkings');return{getDataRange(){return{getValues(){reads++;return[h,...data];},getDisplayValues(){displayReads++;return[h,...data.map((r,i)=>r.map((v,j)=>h[j]==='StatedDuration'&&options.durationDisplay?options.durationDisplay[i]:String(v??'')))];}};}};}};}}});vm.runInContext(code,ctx);
 return{get(query,exactPlate){const result=ctx.getRegistrationSuggestions(query,exactPlate);assert.equal(JSON.stringify(data),original);return JSON.parse(JSON.stringify(result));},reads:()=>({reads,displayReads})};
}
test('empty normalized query returns all empty lists without reading Sheets',()=>{const s=server();const result=s.get(' \t');for(const field of fields)assert.deepEqual(result[field],[]);assert.deepEqual(s.reads(),{reads:0,displayReads:0});assert.throws(()=>s.get(null),/рядком/);});
test('partial normalized plate search covers old records past both 30 and 100 matches',()=>{
 const data=[row('old',0,{Brand:'OnlyOld'}),...Array.from({length:140},(_,i)=>row('id'+i,i+1)),row('unrelated',200,{Plate:'OTHER',Brand:'Wrong'})];
 for(const query of ['ax 0000 xa','АХ0000ХА','0000','ха']){const s=server(data);assert.deepEqual(s.get(query).Brand,[{value:'OnlyOld',label:'OnlyOld',parkingId:'old'}]);assert.deepEqual(s.reads(),{reads:1,displayReads:1});}
});
test('unique values use newest related parkingId and numeric zero is not empty',()=>{
 const s=server([row('old',1,{Tips:0,Brand:'Same',SpotId:2}),row('new',3,{Tips:0,Brand:' Same ',SpotId:2}),row('middle',2,{Brand:'Other'})]);
 const result=s.get('0000');assert.deepEqual(result.Brand.map(x=>[x.value,x.parkingId]),[['Same','new'],['Other','middle']]);assert.deepEqual(result.Tips,[{value:0,label:'0',parkingId:'new'}]);assert.deepEqual(result.SpotId,[{value:2,label:'Spot 2',parkingId:'new'}]);
});
test('each suggestion field is capped at 10 newest distinct values',()=>{
 const data=Array.from({length:25},(_,i)=>row('id'+i,i,{Plate:'AX0000XA'+i,SpotId:i,Tips:i,StatedDuration:'duration'+i,Brand:'brand'+i,Model:'model'+i,LastName:'name'+i,Room:'room'+i,Phones:'phone'+i,Notes:'note'+i}));
 const result=server(data).get('0000');assert.deepEqual(Object.keys(result).sort(),fields.sort());
 for(const field of fields){assert.equal(result[field].length,10);assert.equal(result[field][0].parkingId,'id24');assert.equal(result[field][9].parkingId,'id15');}
});
test('blank fields omitted, full name joins only nonempty parts, missing spot name retains numeric key',()=>{
 const result=server([row('id',0,{LastName:' Last ',FirstName:' ',MiddleName:'Middle',Brand:'  ',SpotId:999})]).get('0000');
 assert.equal(result.FullName[0].value,'Last Middle');assert.equal(result.SpotId[0].value,999);assert.equal(result.SpotId[0].label,'Паркомісце #999');assert.deepEqual(result.Brand,[]);assert.deepEqual(result.Tips,[]);assert.deepEqual(result.Notes,[]);
 assert.deepEqual(server().get('missing').Room,[]);
});
test('durations are display strings for Date, fractional numeric and text cells; no Date leaves DTO',()=>{
 const data=[row('date',3,{StatedDuration:new Date('1899-12-30T00:30:00Z')}),row('numeric',2,{StatedDuration:1/24}),row('text',1,{StatedDuration:'2:30'})];
 const result=server(data,{durationDisplay:['0:30','1:00','2:30']}).get('0000');assert.deepEqual(result.StatedDuration.map(x=>x.value),['0:30','1:00','2:30']);
 assert.ok(result.StatedDuration.every(x=>typeof x.value==='string'));assert.doesNotMatch(JSON.stringify(result),/1899/);
});
test('headers, duplicate Ids, invalid dates and read errors fail safely without writes',()=>{
 for(const field of headers)assert.throws(()=>server([],{headers:headers.filter(h=>h!==field)}).get('0000'),/стовпець/);
 assert.throws(()=>server([],{headers:[...headers,'Brand']}).get('0000'),/дублюватися/);
 assert.throws(()=>server([row('same',0),row('same',1)]).get('0000'),/Id/);
 assert.throws(()=>server([row('bad',0,{CheckIn:'invalid'})]).get('0000'),/дата/);
 assert.throws(()=>server([],{error:true}).get('0000'),e=>!/PRIVATE/.test(e.message));
});


test('exact normalized vehicle history excludes prefix/suffix plates before aggregation and preserves all old alternatives',()=>{
 const data=[row('old',0,{Brand:'OnlyOld',Plate:'ax 0000 xa',Tips:0}),...Array.from({length:140},(_,i)=>row('id'+i,i+1,{Brand:'Newest'})),row('other',300,{Plate:'AX0000XA9',Brand:'Wrong',Tips:99}),row('prefix',400,{Plate:'XAX0000XA',Brand:'WrongPrefix'})];
 const s=server(data);const result=s.get('АХ 0000 ХА',true);assert.deepEqual(result.Brand.map(x=>[x.value,x.parkingId]),[['Newest','id139'],['OnlyOld','old']]);assert.deepEqual(result.Plate,[{value:'AX0000XA',label:'AX0000XA',parkingId:'id139'}]);assert.deepEqual(result.Tips,[{value:0,label:'0',parkingId:'old'}]);assert.deepEqual(s.reads(),{reads:1,displayReads:1});assert.ok(s.get('0000').Brand.some(x=>x.value==='Wrong'));
});

test('exact context caps each field at ten newest unique values and keeps duration serializable',()=>{
 const s=server(Array.from({length:25},(_,i)=>row('id'+i,i,{Brand:'Brand'+i,StatedDuration:'0:30'})));const r=s.get('AX0000XA',true);assert.equal(r.Brand.length,10);assert.equal(r.Brand[0].parkingId,'id24');assert.equal(r.Brand[9].parkingId,'id15');assert.deepEqual(r.StatedDuration,[{value:'0:30',label:'0:30',parkingId:'id24'}]);assert.deepEqual(s.get('absent',true).Plate,[]);assert.throws(()=>s.get('0000','true'),/режим/);
});
