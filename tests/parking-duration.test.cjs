const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const bundle=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
const headers=['Id','Plate','SpotId','LastName','FirstName','MiddleName','Brand','Model','Room','Phones','Notes','StatedDuration'];
function read(raw,display){
 const row=['test-id','TEST',null,'','','','','','','','',raw];let displayReads=0;
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,SpreadsheetApp:{openById(){return{getSheetByName(name){assert.equal(name,'Parkings');return{
  getDataRange:()=>({getValues:()=>[headers,row]}),
  getRange(r,c,h,w){assert.equal(r,2);assert.equal(c,headers.indexOf('StatedDuration')+1);assert.equal(h,1);assert.equal(w,1);return{getDisplayValue(){displayReads++;return display;}};}
 };}};}}});
 vm.runInContext(bundle,ctx);const dto=ctx.getParkingById('test-id');
 assert.equal(displayReads,1);assert.equal(dto.StatedDuration,display);
 const serialized=JSON.parse(JSON.stringify(dto));assert.equal(serialized.StatedDuration,display);
 for(const value of Object.values(dto)){assert.notEqual(Object.prototype.toString.call(value),'[object Date]');assert.notEqual(value,undefined);}
 assert.equal(row[row.length-1],raw);return dto;
}
test('empty duration stays an explicit empty string',()=>{read('','');read(null,'');});
for(const [hour,minute,display] of [[0,30,'0:30'],[1,0,'1:00'],[2,30,'2:30']]){
 test('time cell represented as Date is copied as displayed '+display,()=>read(new Date(Date.UTC(1899,11,30,hour,minute)),display));
 test('time cell represented as numeric day fraction is copied as displayed '+display,()=>read((hour*60+minute)/1440,display));
 test('text duration remains '+display,()=>read(display,display));
}
test('long duration preserves displayed elapsed hours without Date timezone conversion',()=>read(26.5/24,'26:30'));
test('free text duration remains unchanged',()=>read('2 hours','2 hours'));
