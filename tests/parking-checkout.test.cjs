// Run after npm run build: node --test tests/parking-checkout.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
const bundle=fs.readFileSync(path.join(root,'dist/Code.gs'),'utf8');
function fromSheet(checkOut){
 let contextDate;
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,SpreadsheetApp:{openById(){return{getSheetByName(name){return{getDataRange(){return{getDisplayValues(){return [];},getValues(){if(name==='Employees')return[['Id','Name','Role','IsActive'],[1,'Test employee','attendant',true]];return[['Id','Plate','CheckIn','CheckOut','CreatedBy','Room','SpotId','Tips','StatedDuration','LastName','FirstName','MiddleName','Phones'],['test-id','TEST',new contextDate('2026-11-24T08:00:00Z'),checkOut instanceof Date?new contextDate(checkOut.getTime()):checkOut,1,'','','','','','','','']];}};}};}};}}});
 vm.runInContext(bundle,ctx);contextDate=vm.runInContext('Date',ctx);
 return ctx.getRecentParkings()[0];
}
function assertTransport(record,expected){
 assert.equal(Object.prototype.hasOwnProperty.call(record,'CheckOut'),true);
 assert.equal(record.CheckOut,expected);
 const copy=JSON.parse(JSON.stringify(record));
 assert.equal(Object.prototype.hasOwnProperty.call(copy,'CheckOut'),true);
 assert.equal(copy.CheckOut,expected);
 assert.equal(typeof copy.CheckIn,'string');
 assert.equal(Object.prototype.toString.call(copy.CheckOut)==='[object Date]',false);
}
for(const empty of ['',null,undefined])test('empty sheet CheckOut '+String(empty)+' remains explicit empty string after JSON round-trip',()=>assertTransport(fromSheet(empty),''));
test('Date cell becomes ISO string after complete GAS wrapper path',()=>assertTransport(fromSheet(new Date('2026-11-24T09:30:00Z')),'2026-11-24T09:30:00.000Z'));
test('ISO text cell is normalized to UTC',()=>assertTransport(fromSheet('2026-11-24T11:30:00+02:00'),'2026-11-24T09:30:00.000Z'));
const compiled=ts.transpileModule(fs.readFileSync(path.join(root,'src/server/services/ParkingService.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS}}).outputText;
const sandbox={exports:{},require(){return{EmployeeRepository:class{},ParkingRepository:class{},ParkingSpotRepository:class{},normalizePlate(){throw new Error('Registration must not run in journal tests');}};}};
vm.runInNewContext(compiled,sandbox);
for(const mode of ['absent','undefined','null','empty','date'])test('service explicitly supplies CheckOut for '+mode+' repository record',()=>{
 const record={Id:'id',Plate:'unchanged plate',CheckIn:'2026-11-24T08:00:00.000Z',CreatedBy:1};
 if(mode!=='absent')record.CheckOut=mode==='date'?'2026-11-24T09:30:00.000Z':mode==='null'?null:mode==='empty'?'':undefined;
 const service=new sandbox.exports.ParkingService({getAll:()=>[{Id:1,Name:'Test employee'}]},{getAll:()=>[record]});
 const result=service.getRecentParkings()[0];assertTransport(result,mode==='date'?record.CheckOut:'');
 assert.equal(result.Plate,'unchanged plate');
});
test('invalid CheckOut date is still rejected',()=>assert.throws(()=>fromSheet('not-a-date'),/CheckOut/));
test('JSON preserves null but omits undefined: omission alone does not prove a GAS null bug',()=>{
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(JSON.stringify({CheckOut:null})),'CheckOut'),true);
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(JSON.stringify({CheckOut:undefined})),'CheckOut'),false);
  assert.deepEqual(JSON.parse(JSON.stringify({CheckOut:''})),{CheckOut:''});
});
