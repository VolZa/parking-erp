const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');
const source=fs.readFileSync(path.resolve(__dirname,'../src/client/ts/parkingCard.ts'),'utf8');const ctx={exports:{}};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText,ctx);const {plannedDeparture,plannedDepartureDisplay,formatUkraineTime,elapsedStay,roomCategory}=ctx.exports;
const start='2026-11-24T08:00:00Z';const atHours=h=>new Date(Date.parse(start)+h*3600000).toISOString();
test('duration parsing adds elapsed minutes across midnight and dates without treating duration as Date',()=>{
 for(const [duration,minutes] of [['0:30',30],['00:40',40],['2:15',135],['24:00',1440],['0:00',0]])assert.equal(plannedDeparture('2026-11-24T21:50:00Z',duration),new Date(Date.parse('2026-11-24T21:50:00Z')+minutes*60000).toISOString());
 for(const bad of ['', 'tomorrow', '1:60', '-1:30', '12:00:00', '1899-12-30', '99999999999999999:00'])assert.equal(plannedDeparture(start,bad),'');assert.equal(plannedDeparture('bad','0:30'),'');
});
test('format uses Ukrainian winter/summer local time and calendar rollover independent of host zone',()=>{
 assert.equal(formatUkraineTime(start),'24.11 10:00');assert.equal(formatUkraineTime('2026-07-01T08:00:00Z'),'01.07 11:00');assert.equal(formatUkraineTime('2026-11-24T22:00:00Z'),'25.11 00:00');assert.equal(formatUkraineTime(plannedDeparture('2026-11-24T21:50:00Z','0:30')),'25.11 00:20');assert.equal(formatUkraineTime('bad'),'');
});
test('planned elapsed time remains correct through Ukrainian daylight saving transitions',()=>{
 assert.equal(formatUkraineTime('2026-03-29T00:45:00Z'),'29.03 02:45');assert.equal(formatUkraineTime(plannedDeparture('2026-03-29T00:45:00Z','0:30')),'29.03 04:15');
 assert.equal(formatUkraineTime('2026-10-25T00:45:00Z'),'25.10 03:45');assert.equal(formatUkraineTime(plannedDeparture('2026-10-25T00:45:00Z','0:30')),'25.10 03:15');
});
test('elapsed boundaries 24:00 and 24:01, completed/open stay and future input',()=>{
 for(const [minutes,text,days] of [[0,'00:00',false],[30,'00:30',false],[1440,'24:00',false],[1441,'1 доба',true],[1800,'1 доба',true],[3000,'2 доби',true]]){const now=Date.parse(start)+minutes*60000;for(const result of [elapsedStay(start,'',now),elapsedStay(start,new Date(now).toISOString(),0)]){assert.equal(result.text,text);assert.equal(result.days,days);}}
 assert.equal(elapsedStay(start,'',Date.parse(start)-60000).text,'00:00');assert.equal(elapsedStay('bad','').text,'');
});
test('full elapsed days use Ukrainian declension including teens and compound numbers',()=>{
 for(const [day,word] of [[1,'доба'],[2,'доби'],[4,'доби'],[5,'діб'],[11,'діб'],[12,'діб'],[14,'діб'],[21,'доба'],[22,'доби'],[25,'діб'],[101,'доба'],[111,'діб']]){const result=elapsedStay(start,atHours(day*24+1));assert.equal(result.text,day+' '+word);assert.equal(result.days,true);}
});
test('room category requires finite numeric nonempty input with neutral 600',()=>{
 for(const [value,expected] of [['0','room-low'],['599','room-low'],[' 101 ','room-low'],['601','room-high'],['999','room-high'],['600',''],['',''],['  ',''],['suite',''],['Infinity','']])assert.equal(roomCategory(value),expected);
});


const planStart='2026-11-26T07:30:00Z';const planTime=Date.parse('2026-11-26T08:00:00Z');
for(const [offset,text,overdue] of [[-60000,'План: 26.11 10:00',false],[0,'План: 26.11 10:00',false],[1,'00:00',true],[59999,'00:00',true],[60000,'00:01',true],[155*60000,'02:35',true],[24*3600000,'24:00',true],[(24*60+1)*60000,'1 доба',true],[32*3600000,'1 доба',true],[3*24*3600000,'3 доби',true],[5*24*3600000,'5 діб',true]])test('planned departure / overdue boundary offset '+offset,()=>{
 const result=plannedDepartureDisplay(planStart,'0:30','',planTime+offset);assert.equal(result.text,text);assert.equal(result.overdue,overdue);assert.equal(result.dateTime,overdue?'':'2026-11-26T08:00:00.000Z');
});

test('no duration or invalid duration remains blank, while on-time completed parking shows its planned date',()=>{
 for(const duration of ['', 'tomorrow', '0:99']){const result=plannedDepartureDisplay(planStart,duration,'',planTime+3600000);assert.equal(result.text,'');assert.equal(result.overdue,false);}
 for(const CheckOut of ['2026-11-26T07:45:00Z','2026-11-26T08:00:00Z']){const result=plannedDepartureDisplay(planStart,'0:30',CheckOut,planTime+5*86400000);assert.equal(result.text,'План: 26.11 10:00');assert.equal(result.overdue,false);}
});


for(const [minutes,text,overdue] of [[-15,'План: 26.11 10:00',false],[0,'План: 26.11 10:00',false],[35,'00:35',true],[155,'02:35',true],[1440,'24:00',true],[1441,'1 доба',true],[3*1440+65,'3 доби',true],[5*1440,'5 діб',true]])test('completed parking freezes departure delay at '+minutes+' minutes',()=>{
 const CheckOut=new Date(planTime+minutes*60000).toISOString();for(const now of [planTime-86400000,planTime+10*86400000]){const result=plannedDepartureDisplay(planStart,'0:30',CheckOut,now);assert.equal(result.text,text);assert.equal(result.overdue,overdue);assert.equal(result.dateTime,overdue?'':'2026-11-26T08:00:00.000Z');}
});
test('completed parking without a stated duration has no planned or overdue display',()=>{for(const duration of ['', ' ', 'invalid']){const result=plannedDepartureDisplay(planStart,duration,'2026-11-30T08:00:00Z');assert.equal(result.text,'');assert.equal(result.overdue,false);}});

for(const [brand,model,text] of [[' Рено ',' Сандеро ','Рено Сандеро'],['Рено','','Рено'],['','Сандеро','Сандеро'],[undefined,null,''],['  ','  ','']])test('vehicle description: '+JSON.stringify([brand,model]),()=>{assert.equal(ctx.exports.vehicleDescription(brand,model),text);});
