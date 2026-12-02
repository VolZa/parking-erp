const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const code=fs.readFileSync(path.join(root,'dist/Code.gs'),'utf8');
function server(options={}) {
 const rows=options.rows??[['Plate','Id','CheckOut'],['TEST-A','other',''],['TEST-B','target',''],['TEST-C','tail','done']];
 let held=false, releases=0, deleted=[];
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,
  LockService:{getScriptLock:()=>({tryLock(){if(options.busy||held)return false;held=true;return true;},releaseLock(){assert.ok(held);held=false;releases++;}})},
  SpreadsheetApp:{openById(){return{getSheetByName(){return{
   getDataRange(){assert.ok(held);return{getValues(){return rows.map(r=>r.slice());}};},
   getRange(row,col){assert.ok(held);return{getValue(){return options.moved?'moved':rows[row-1][col-1];}};},
   deleteRow(row){assert.ok(held);if(options.concurrent)assert.throws(()=>ctx.deleteParking('target'),/DELETE_BUSY/);
    if(options.failBefore)throw Error('PRIVATE');deleted.push(row);rows.splice(row-1,1);if(options.failAfter)throw Error('PRIVATE');}
  };}};},flush(){assert.ok(held);if(options.flushError)throw Error('PRIVATE');}}});
 vm.runInContext(code,ctx);
 return {rows,run:id=>ctx.deleteParking(id),deleted,get releases(){return releases;},get held(){return held;}};
}
test('physical delete resolves Id under lock and preserves all other rows and headers',()=>{
 const s=server();const before=structuredClone(s.rows);assert.deepEqual(JSON.parse(JSON.stringify(s.run(' target '))),{Id:'target',Deleted:true});
 assert.deepEqual(s.deleted,[3]);assert.deepEqual(s.rows,[before[0],before[1],before[3]]);assert.equal(s.releases,1);assert.equal(s.held,false);
 assert.throws(()=>s.run('target'),/DELETE_MISSING/);assert.deepEqual(s.deleted,[3]);
});
test('invalid Id never acquires a lock; missing/duplicate Id never deletes',()=>{
 for(const id of ['', ' ',null,undefined,42,{},[]]){const s=server();assert.throws(()=>s.run(id),/ідентифікатор/);assert.equal(s.releases,0);assert.equal(s.deleted.length,0);}
 for(const rows of [[['Id'],['other']],[['Id'],['target'],['target']],[['Id','Id'],['target','target']],[['Plate'],['TEST']]]){
  const s=server({rows});assert.throws(()=>s.run('target'));assert.equal(s.deleted.length,0);assert.equal(s.releases,1);
 }
});
test('concurrent request, changed row and busy lock cannot delete another row',()=>{
 const s=server({concurrent:true});s.run('target');assert.deepEqual(s.deleted,[3]);
 for(const options of [{busy:true},{moved:true}]){const s=server(options);assert.throws(()=>s.run('target'),/DELETE_BUSY|DELETE_CHANGED/);assert.equal(s.deleted.length,0);assert.equal(s.held,false);}
});
test('delete and flush failure expose uncertainty without retries or recovery writes',()=>{
 for(const options of [{failBefore:true},{failAfter:true},{flushError:true}]){const s=server(options);assert.throws(()=>s.run('target'),e=>/DELETE_UNCERTAIN/.test(e.message)&&!e.message.includes('PRIVATE'));assert.equal(s.releases,1);assert.ok(s.deleted.length<=1);}
});

const ts=require('typescript');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.attrs={};this.dataset={};this.classList={toggle:(k,v)=>this[k]=v};}
 setAttribute(k,v){this.attrs[k]=v;}
 append(...x){this.children.push(...x);}
 addEventListener(k,f){(this.handlers[k]??=[]).push(f);}
 fire(k,event={}){for(const f of this.handlers[k]??[])f({preventDefault(){},stopPropagation(){},...event});}
 showModal(){this.open=true;} close(){this.open=false;} remove(){this.removed=true;} focus(){}
}
function client(){
 const source=fs.readFileSync(path.join(root,'src/client/ts/main.ts'),'utf8');
 const block=source.slice(source.indexOf('let deletePending = false;'),source.indexOf('function checkoutFromCard'));
 const document={createElement:tag=>new Element(tag),body:new Element('body'),querySelectorAll:()=>[]};
 const calls={rpc:[],journal:0,occupancy:0};let success,failure;
 const runner={withSuccessHandler(f){success=f;return this;},withFailureHandler(f){failure=f;return this;},deleteParking(id){calls.rpc.push(id);}};
 const ctx=vm.createContext({document,google:{script:{run:runner}},mode:'search',checkoutPending:null,submitting:false,
  checkoutStatus:new Element(),elapsedDisplays:[],journalRecords:[],occupancyView:'occupied',
  closeOccupancy(){calls.occupancy++;},occupancyButtons:{occupied:{click(){calls.occupancy++;}}},loadJournal(){calls.journal++;}});
 vm.runInContext(ts.transpileModule(block+'\n(globalThis).openDelete = deleteFromCard;', {compilerOptions:{target:ts.ScriptTarget.ES2019}}).outputText,ctx);
 return{ctx,calls,open(){ctx.openDelete({Id:'target',Plate:'TEST'});return document.body.children.at(-1);},success:r=>success(r),failure:r=>failure(r)};
}
test('cancel does not write; confirmation contains plate and irreversible warning',()=>{
 const c=client(),d=c.open();assert.match(d.children[0].textContent,/TEST.*неможливо/);d.children[1].fire('click');assert.equal(d.removed,true);assert.equal(c.calls.rpc.length,0);
});
test('confirm sends only Id once, refreshes journal and open occupancy without changing filters',()=>{
 const c=client(),d=c.open();d.children[2].fire('click');d.children[2].fire('click');assert.deepEqual(c.calls.rpc,['target']);assert.equal(d.children[1].disabled,true);
 c.success({Id:'target',Deleted:true});assert.equal(d.removed,true);assert.equal(c.calls.journal,1);assert.equal(c.calls.occupancy,2);assert.equal(c.ctx.mode,'search');
 c.success({Id:'target',Deleted:true});assert.equal(c.calls.journal,1);
});
test('server error or invalid DTO retains cards and warns without retrying',()=>{
 for(const kind of ['failure','invalid']){const c=client(),d=c.open();d.children[2].fire('click');if(kind==='failure')c.failure({message:'network'});else c.success({Deleted:true});
  assert.equal(d.removed,true);assert.equal(c.calls.journal,0);assert.equal(c.calls.rpc.length,1);assert.match(c.ctx.checkoutStatus.textContent,/міг бути видалений/);assert.ok(c.open());
 }
});
test('diagnostic panel, module and accessor are removed while keyboard guard remains',()=>{
 const html=fs.readFileSync(path.join(root,'dist/Index.html'),'utf8');assert.doesNotMatch(html,/plateKeyboardDiagnostics|plate-keyboard-diagnostics|getDiagnostics/);
 assert.match(html,/input.readOnly = originalReadOnly \|\| eligible\(\)/);assert.match(html,/plate-keyboard-actions/);
});
test('swipe reveals and closes, vertical scrolling does not reveal, only one stays open',()=>{
 const document={createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)};const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'src/client/ts/parkingDeletion.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS}}).outputText,{document,exports});
 let deletes=0;const one=exports.attachCardDeletion(new Element('article'),()=>deletes++),two=exports.attachCardDeletion(new Element('article'),()=>deletes++);
 const swipe=(node,dx,dy=0)=>{node.fire('pointerdown',{isPrimary:true,pointerType:'touch',pointerId:1,clientX:0,clientY:0});node.fire('pointermove',{pointerId:1,clientX:dx,clientY:dy});node.fire('pointerup');};
 swipe(one,8,80);assert.equal(one['is-open'],false);swipe(one,70);assert.equal(one['is-open'],true);assert.equal(deletes,0);
 swipe(two,70);assert.equal(one['is-open'],false);assert.equal(two['is-open'],true);swipe(two,-70);assert.equal(two['is-open'],false);
 two.children[2].fire('click');assert.equal(two['is-open'],true);two.children[0].fire('click');assert.equal(deletes,1);
 two.children[2].fire('click');assert.equal(two['is-open'],false);
});
