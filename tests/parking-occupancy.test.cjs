const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');
const code=fs.readFileSync(path.resolve(__dirname,'../dist/Code.gs'),'utf8');
function occupancyServer(options={}){
 const spots=options.spots??[['Name','Id'],['Second',2],['Zero',0],['First',1]];const rows=options.rows??[['CheckOut','Plate','SpotId'],['','AA',2],['','BB',2],['2026-11-27T10:00:00Z','OLD',0],['','NO_SPOT',''],['','UNKNOWN',999]];const calls={ParkingSpots:0,Parkings:0,writes:0};
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,SpreadsheetApp:{openById(){if(options.openError)throw Error('PRIVATE');return{getSheetByName(name){if(options.missing===name)return null;return{getDataRange(){return{getValues(){calls[name]++;if(options.readError===name)throw Error('PRIVATE');return(name==='ParkingSpots'?spots:rows).map(r=>r.slice());}};},getRange(){calls.writes++;throw Error('No cell operations');},appendRow(){calls.writes++;throw Error('No writes');}};}};}},LockService:{getScriptLock(){throw Error('No locks for read-only view');}}});vm.runInContext(code,ctx);
 return{calls,rows,get(){const before=JSON.stringify({spots,rows});const value=ctx.getParkingSpotOccupancy();assert.equal(JSON.stringify({spots,rows}),before);assert.equal(calls.writes,0);return JSON.parse(JSON.stringify(value));}};
}

test('occupancy preserves directory order, lists every active plate, flags conflicts, and exposes only necessary DTO fields',()=>{
 const s=occupancyServer();const r=s.get();assert.deepEqual(r,[{Id:2,Name:'Second',Plates:['AA','BB'],Conflict:true},{Id:0,Name:'Zero',Plates:[],Conflict:false},{Id:1,Name:'First',Plates:[],Conflict:false}]);assert.equal(s.calls.ParkingSpots,1);assert.equal(s.calls.Parkings,1);
});
test('blank nullable SpotId is ignored, unknown directory keys are omitted and zero is a valid spot',()=>{
 const s=occupancyServer({rows:[['SpotId','CheckOut','Plate'],['','','Blank'],[null,null,'Null'],[undefined,undefined,'Missing'],[0,'','ZeroPlate'],[999,'','Unknown']]});assert.deepEqual(s.get().find(s=>s.Id===0).Plates,['ZeroPlate']);assert.equal(s.get().length,3);
});
test('all nonempty departures make spots free, and a later read reflects departure without writing',()=>{
 const s=occupancyServer({rows:[['SpotId','CheckOut','Plate'],[2,'','AA']]});assert.deepEqual(s.get()[0].Plates,['AA']);s.rows[1][1]='2026-11-27T10:00:00Z';assert.deepEqual(s.get()[0].Plates,[]);assert.equal(s.calls.Parkings,2);
 for(const value of [' ',0,'invalid',new Date()])assert.deepEqual(occupancyServer({rows:[['SpotId','CheckOut','Plate'],[2,value,'AA']]}).get()[0].Plates,[]);
});
test('empty directory and empty parking journal return serializable empty/free results',()=>{
 assert.deepEqual(occupancyServer({spots:[['Id','Name']]}).get(),[]);const r=occupancyServer({rows:[['SpotId','Plate','CheckOut']]}).get();assert.ok(r.every(s=>!s.Conflict&&s.Plates.length===0));
});
test('occupancy validates headers and active assignments without returning internal error details',()=>{
 for(const rows of [[['SpotId','Plate']], [['SpotId','Plate','CheckOut','SpotId']], [['SpotId','Plate','CheckOut'],['bad','AA','']], [['SpotId','Plate','CheckOut'],[2,'','']], [['SpotId','Plate','CheckOut'],[1.2,'AA','']]])assert.throws(()=>occupancyServer({rows}).get(),e=>/Не вдалося завантажити зайнятість/.test(e.message)&&!/PRIVATE/.test(e.message));
 for(const spots of [[['Id','Name'],[1,'A'],[1,'B']],[['Id','Id','Name']]])assert.throws(()=>occupancyServer({spots}).get(),/Не вдалося/);
});
test('sheet/read failures surface controlled errors with no writes or locks',()=>{
 for(const options of [{openError:true},{missing:'ParkingSpots'},{missing:'Parkings'},{readError:'ParkingSpots'},{readError:'Parkings'}]){const s=occupancyServer(options);assert.throws(()=>s.get(),e=>/Не вдалося/.test(e.message)&&!/PRIVATE/.test(e.message));assert.equal(s.calls.writes,0);}
});
