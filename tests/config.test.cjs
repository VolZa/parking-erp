const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
const configSource=fs.readFileSync(path.join(root,'src/server/config.ts'),'utf8');
const bundle=fs.readFileSync(path.join(root,'dist/Code.gs'),'utf8');
const client=fs.readFileSync(path.join(root,'dist/Index.html'),'utf8');
const message=/Не налаштовано SPREADSHEET_ID.*Script Properties/;

function directConfig(raw){
 const calls=[];const ctx={exports:{},PropertiesService:{getScriptProperties(){calls.push('script');return{getProperty(name){calls.push(name);return raw;}};}}};
 vm.runInNewContext(ts.transpileModule(configSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText,ctx);
 return{get:()=>ctx.exports.getSpreadsheetId(),calls};
}
test('configuration reads named Script Property at runtime and trims surrounding whitespace',()=>{
 const c=directConfig('  test-only-book  ');assert.equal(c.get(),'test-only-book');assert.deepEqual(c.calls,['script','SPREADSHEET_ID']);
});
for(const value of [null,'','   ','\t\r\n'])test('absent/empty configuration fails with controlled guidance and no fallback: '+JSON.stringify(value),()=>{
 const c=directConfig(value);assert.throws(c.get,message);assert.deepEqual(c.calls,['script','SPREADSHEET_ID']);
});
function gas(property){
 let current=property;const opened=[];let reads=0;
 const tables={Employees:[['Id','Name','Role','IsActive'],[1,'Test employee','attendant',true]],ParkingSpots:[['Id','Name'],[1,'Test spot']],Parkings:[['Id','Plate','CheckIn','CheckOut','CreatedBy','Room','SpotId','Tips','StatedDuration','LastName','FirstName','MiddleName','Phones']]};
 const ctx=vm.createContext({console:{info(){},error(){}},PropertiesService:{getScriptProperties:()=>({getProperty(name){assert.equal(name,'SPREADSHEET_ID');reads++;return current;}})},SpreadsheetApp:{openById(id){opened.push(id);return{getSheetByName:name=>({getDataRange:()=>({getValues:()=>tables[name],getDisplayValues:()=>tables[name]})})};}}});
 vm.runInContext(bundle,ctx);return{ctx,opened,reads:()=>reads,set:value=>{current=value;}};
}
test('all three repository reads open only the configured book and re-read changed properties',()=>{
 const s=gas('test-book-a');for(const name of ['getActiveEmployees','getParkingSpots','getRecentParkings'])s.ctx[name]();assert.deepEqual(s.opened,['test-book-a','test-book-a','test-book-a']);assert.equal(s.reads(),3);
 s.set('test-book-b');for(const name of ['getActiveEmployees','getParkingSpots','getRecentParkings'])s.ctx[name]();assert.deepEqual(s.opened.slice(3),['test-book-b','test-book-b','test-book-b']);
 for(const name of ['Employee','Parking','ParkingSpot']){const source=fs.readFileSync(path.join(root,'src/server/repositories/'+name+'Repository.ts'),'utf8');assert.match(source,/openById\(getSpreadsheetId\(\)\)/);assert.doesNotMatch(source,/\bSPREADSHEET_ID\b/);}
});
for(const property of [null,'','   '])test('missing configuration propagates safely through each read RPC before any spreadsheet access: '+JSON.stringify(property),()=>{
 const s=gas(property);for(const name of ['getActiveEmployees','getParkingSpots','getRecentParkings'])assert.throws(()=>s.ctx[name](),message);assert.equal(s.opened.length,0);
});
test('only server code reads configuration: client bundle and response DTOs do not receive its value',()=>{
 const sentinel='private-test-only-book-marker';const s=gas(sentinel);const results=['getActiveEmployees','getParkingSpots','getRecentParkings'].map(name=>s.ctx[name]());assert.equal(JSON.stringify(results).includes(sentinel),false);
 assert.doesNotMatch(client,/SPREADSHEET_ID|PropertiesService|getSpreadsheetId/);assert.equal(s.ctx.getSpreadsheetId,undefined);assert.equal(s.ctx.ParkingGasHandlers.getSpreadsheetId,undefined);assert.equal(bundle.includes(sentinel),false);
});
test('legacy Код.js is not a webpack input, copied asset or import from current sources',()=>{
 const webpack=fs.readFileSync(path.join(root,'webpack.config.js'),'utf8');assert.doesNotMatch(webpack,/Код\.js/);assert.match(webpack,/entry: '\.\/src\/server\/main\.ts'/);
 function check(dir){for(const file of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,file.name);if(file.isDirectory())check(full);else assert.equal(fs.readFileSync(full,'utf8').includes('Код.js'),false);}}check(path.join(root,'src'));
});
