const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
function read(rows,options={}){
 const before=JSON.stringify(rows);
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,SpreadsheetApp:{openById(){if(options.openError)throw Error('PRIVATE');return{getSheetByName(name){assert.equal(name,'ParkingSpots');if(options.missing)return null;return{getDataRange(){if(options.readError)throw Error('PRIVATE');return{getValues:()=>rows};}};}};}}});
 vm.runInContext(code,ctx);const result=ctx.getParkingSpots();assert.equal(JSON.stringify(rows),before);return JSON.parse(JSON.stringify(result));
}
test('GAS wrapper reads reordered headers, sorts numeric Id and returns only Id and Name',()=>{
 assert.deepEqual(read([['Name','Other','Id'],[' Ten ','private',10],['Two','private',2],['One','private',1]]),[{Id:1,Name:'One'},{Id:2,Name:'Two'},{Id:10,Name:'Ten'}]);
});
test('empty directory and blank rows return empty array',()=>{
 assert.deepEqual(read([['Id','Name']]),[]);assert.deepEqual(read([['Id','Name'],['',''],[null,undefined]]),[]);
});
test('required headers must occur exactly once',()=>{
 for(const headers of [[],['Id'],['Name'],['Id','Name','Id'],['Id','Name','Name']])assert.throws(()=>read([headers]),/заголовки/);
});
test('duplicate keys and invalid Id or Name are rejected',()=>{
 assert.throws(()=>read([['Id','Name'],[1,'A'],[1,'B']]),/унікальний/);
 for(const row of [['1','Name'],[1.5,'Name'],[NaN,'Name'],[1,' '],[1,12]])assert.throws(()=>read([['Id','Name'],row]),/Некоректні дані/);
});
test('missing sheet and read failures return safe messages',()=>{
 assert.throws(()=>read([],{missing:true}),/ParkingSpots/);
 for(const options of [{openError:true},{readError:true}])assert.throws(()=>read([],options),e=>/довідник/.test(e.message)&&!/PRIVATE/.test(e.message));
});
