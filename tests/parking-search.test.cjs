// Personal and vehicle data below are deliberately synthetic test fixtures.
// Run after npm run build: node --test tests/parking-*.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const code=fs.readFileSync(path.join(root,'dist/Code.gs'),'utf8');
const html=fs.readFileSync(path.join(root,'dist/Index.html'),'utf8');
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const headers=['Id','Plate','CheckIn','CheckOut','CreatedBy','Room','SpotId','Tips','StatedDuration','LastName','FirstName','MiddleName','Phones'];
const row=(id,plate,minute=0)=>[String(id),plate,new Date(Date.UTC(2026,10,1)+minute*60000).toISOString(),'',1,'','','','','','','',''];
function server(rows=[],options={}){
 const values=[options.headers??headers,...rows];const before=JSON.stringify(values);const serverLogs=[];let parkingReads=0;
 const ctx=vm.createContext({PropertiesService:require('./helpers/gasConfig.cjs').PropertiesService,Session:{getScriptTimeZone:()=> 'Europe/Kyiv'},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest(algorithm,value){return [...require('node:crypto').createHash(algorithm).update(value).digest()];},formatDate(date,zone,format){assert.equal(format,'yyyy-MM-dd');const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const get=type=>parts.find(p=>p.type===type).value;return get('year')+'-'+get('month')+'-'+get('day');}},console:{info:(...args)=>serverLogs.push(args),error(){}},SpreadsheetApp:{openById(){if(options.error)throw Error('PRIVATE');return{getSheetByName(name){return{getDataRange(){return{getDisplayValues(){return options.displayed??values.map(row=>row.map(v=>String(v??'')));},getValues(){if(name==='Parkings')parkingReads++;return name==='Employees'?[['Id','Name','Role','IsActive'],[1,'Employee','attendant',true]]:name==='ParkingSpots'?(options.spots??[['Id','Name'],[2,'Second']]):values;} };},getRange(){throw Error('Unexpected write');}};}};}}});
 vm.runInContext(code,ctx);
 return{serverLogs,ctx,reads:()=>parkingReads,search(query,filter,checkInDate){const result=ctx.searchParkings(query,filter,checkInDate);assert.equal(JSON.stringify(values),before);return JSON.parse(JSON.stringify(result));},recent(){return JSON.parse(JSON.stringify(ctx.getRecentParkings()));}};
}
function journalCards(c){return c.elements['journal-cards'].children.map(wrapper=>wrapper.className==='parking-swipe'?wrapper.children[1]:wrapper);}
function journalClient(options={}){
 const confirmations=[]; const timers=new Map(); const intervals=[]; let timerId=0; let now=Date.parse('2026-11-25T08:00:00Z');
 class Clock extends Date {static now(){return now;}};
 class Element{constructor(){this.validity={badInput:false};this.className='';this.classList={contains:name=>this.className.split(/\s+/).includes(name),toggle:(name,force)=>{const names=new Set(this.className.split(/\s+/).filter(Boolean));const add=force===undefined?!names.has(name):force;if(add)names.add(name);else names.delete(name);this.className=[...names].join(' ');return add;}};this.value='';this._text='';Object.defineProperty(this,'textContent',{get:()=>this._text+(this.children??[]).map(child=>child.textContent??'').join(''),set:value=>{this._text=String(value);this.children=[];}});this.disabled=false;this.dataset={};this.attributes={};this.handlers={};this.children=[];}setAttribute(k,v){this.attributes[k]=v;}removeAttribute(k){delete this.attributes[k];}addEventListener(k,v){this.handlers[k]=v;}replaceChildren(...c){this._text='';this.children=c;}append(...c){this.children.push(...c);}add(c){this.children.push(c);}focus(){}}
 class Button extends Element{}class Select extends Element{}class Input extends Element{}class Form extends Element{}
 const elements={'journal-more':new Button(),'spot-replacement-confirmation':new Element(),'spot-replacement-message':new Element(),'cancel-spot-replacement':new Button(),'confirm-spot-replacement':new Button(),'check-spot-registration':new Button(),'plate-controls':new Element(),'registration-plate-slot':new Element(),'journal-plate-slot':new Element(),'spots-occupied':new Button(),'spots-free':new Button(),'spot-occupancy-panel':new Element(),'spot-occupancy-status':new Element(),'spot-occupancy-list':new Element(),'journal-tips-total':new Element(),'journal-checkin-date':new Input(),'clear-journal-date':new Button(),'filter-parked':new Button(),'filter-departed':new Button(),'filter-all':new Button(),'checkout-status':new Element(),'save-parking-edit':new Button(),'parking-operation-heading':new Element(),'parking-edit-help':new Element(),'cancel-parking-edit':new Button(),'parking-journal':new Element(),'registration-suggestions-status':new Element(),'suggestions-Plate':new Element(),'suggestions-SpotId':new Element(),'suggestions-Tips':new Element(),'suggestions-StatedDuration':new Element(),'suggestions-Brand':new Element(),'suggestions-Model':new Element(),'suggestions-FullName':new Element(),'suggestions-Room':new Element(),'suggestions-Phones':new Element(),'suggestions-Notes':new Element(),'tips-controls':new Element(),'parking-tips':new Input(),'parking-extra-controls':new Element(),'parking-brand':new Input(),'parking-model':new Input(),'parking-room':new Input(),'parking-phones':new Input(),'parking-notes':new Input(),'parking-statedduration':new Input(),'full-name-controls':new Element(),'parking-full-name':new Input(),'parking-spot-controls':new Element(),'parking-spot-select':new Select(),'parking-spot-status':new Element(),'mode-search':new Button(),'mode-registration':new Button(),'employee-controls':new Element(),'check-connection':new Button(),'connection-status':new Element(),'employee-select':new Select(),'employee-status':new Element(),'parking-form':new Form(),'parking-plate':new Input(),'register-parking':new Button(),'parking-status':new Element(),'refresh-journal':new Button(),'journal-status':new Element(),'journal-cards':new Element()};elements['register-parking'].disabled=true;
 const diagnosticLogs=[];const logger={log:(...args)=>diagnosticLogs.push(args),info:(...args)=>diagnosticLogs.push(args),error:(...args)=>diagnosticLogs.push(args)};
 const requests=[];const api={};Object.defineProperty(api,'run',{get(){const r={withSuccessHandler(fn){this.success=fn;return this;},withFailureHandler(fn){this.failure=fn;return this;},getRegistrationSuggestions(query,exactPlate){requests.push({name:'suggestions',query,exactPlate,runner:this});},getParkingForEdit(id){requests.push({name:'readEdit',id,runner:this});},updateParking(payload){requests.push({name:'update',payload,runner:this});if(options.updateThrows)throw Error('PRIVATE NETWORK');},getParkingById(id){requests.push({name:'prefill',id,runner:this});},getSpotRegistrationState(spotId,plate){requests.push({name:'spotState',spotId,plate,runner:this});if(!options.manualSpotState)this.success({SpotId:spotId??'',Name:'Spot '+spotId,RegistrationId:'10000000-0000-4000-8000-000000000001',Active:[]});},registerParkingOnSpot(payload,previousId,registrationId){const success=this.success;if(!options.rawSpotResult)this.success=value=>success({...value,Id:registrationId,Closed:previousId.map(Id=>({Id,CheckOut:'2026-11-25T08:00:00Z'})),ReplacedId:previousId[0]??'',ReplacedCheckOut:previousId?'2026-11-25T08:00:00Z':''});requests.push({name:'parking',method:'registerParkingOnSpot',payload,previousId,registrationId,runner:this});},getSpotRegistrationStatus(registrationId,previousId){requests.push({name:'spotStatus',registrationId,previousId,runner:this});},getParkingSpotOccupancy(){requests.push({name:'occupancy',runner:this});},getParkingSpots(){requests.push({name:'spots',runner:this});},getActiveEmployees(){requests.push({name:'employees',runner:this});},searchParkings(query,filter,checkInDate,limit,offset,snapshot){const success=this.success;this.success=value=>{
 if(!options.rawJournalResponse){if(!query&&Array.isArray(value))value={records:value,totalCount:value.length,limit,hasMore:false,tipsTotal:'0'};if(value&&typeof value==='object'&&!Array.isArray(value))value={...value,limit,offset,snapshot:value.snapshot??snapshot??'test-snapshot'};}
 success(value);
};requests.push({name:query?'search':'journal',method:'searchParkings',query,filter,checkInDate,limit,offset,snapshot,runner:this});},getRecentParkings(){requests.push({name:'journal',runner:this});},checkoutParking(id){requests.push({name:'checkout',id,runner:this});if(options.checkoutThrows)throw Error('PRIVATE NETWORK');},testConnection(){requests.push({name:'connection',runner:this});},createParking(payload){requests.push({name:'parking',payload,runner:this});}};return r;}});
 vm.runInContext(script,vm.createContext({console:logger,confirm(message){confirmations.push(message);return typeof options.confirm==='function'?options.confirm(message):(options.confirm??false);},Date:Clock,setInterval(fn,delay){assert.equal(delay,60000);intervals.push(fn);return intervals.length;},setTimeout(fn,delay){assert.equal(delay,300);timers.set(++timerId,fn);return timerId;},clearTimeout(id){timers.delete(id);},document:{createElementNS:()=>new Element(),getElementById:id=>elements[id],createElement:tag=>{const el=new Element();el.tag=tag;return el;}},HTMLElement:Element,HTMLButtonElement:Button,HTMLSelectElement:Select,HTMLInputElement:Input,HTMLFormElement:Form,Option:class{constructor(t,v){this.text=t;this.value=v;}},google:{script:api}}));
 return{elements,requests,diagnosticLogs,confirmations,filter(value){elements['filter-'+value].handlers.click();},minute(){now+=60000;intervals.forEach(fn=>fn());},mode(value){elements[value==='search'?'mode-search':'mode-registration'].handlers.click();},input(value){elements['parking-plate'].value=value;elements['parking-plate'].handlers.input();},tick(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());},latest(name){return requests.filter(x=>x.name===name).slice(-1)[0];},loadEmployees(){requests.find(x=>x.name==='employees').runner.success([{Id:1,Name:'Employee'}]);},submit(){elements['parking-form'].handlers.submit({preventDefault(){}});}};
}
const entry={Brand:'',Model:'',Id:'id',Plate:'AA0000',CheckIn:'2026-11-24T08:00:00.000Z',CheckOut:'',CreatedBy:1,CreatedByName:'Employee',Room:'',SpotId:'',SpotName:'',Tips:'',StatedDuration:'',LastName:'',FirstName:'',MiddleName:'',Phones:''};
const response=(records,totalCount=records.length)=>({records,totalCount,limit:100,hasMore:totalCount>records.length,tipsTotal:'0'});
test('empty query returns newest 30; an empty journal returns none',()=>{
 assert.deepEqual(server().search('  ').records,[]);
 const s=server(Array.from({length:40},(_,i)=>row(i,'P'+i,i)));
 assert.deepEqual(s.search(' \t').records,s.recent());assert.equal(s.search('').records.length,30);
});
test('full/partial queries normalize case, whitespace and Cyrillic on both sides without rewriting Plate',()=>{
 const s=server([row(1,'АХ 0000 ХА'),row(2,'ax0000xa',1),row(3,'OTHER',2)]);
 for(const query of ['AX0000XA','ах 0000 ха','ax 0000 xa','0000','ХА','xA']){
  const r=s.search(query);assert.equal(r.totalCount,2);assert.equal(r.records[0].Plate,'ax0000xa');assert.equal(r.records[1].Plate,'АХ 0000 ХА');
 }
 assert.equal(s.search('missing').totalCount,0);
});
test('search finds old rows outside latest 30 and sorts newest first',()=>{
 const rows=[row('old','MATCH',0),row('new','MATCH',100),...Array.from({length:40},(_,i)=>row(i,'OTHER',i+1))];
 const s=server(rows);assert.equal(s.recent().some(r=>r.Id==='old'),false);
 assert.deepEqual(s.search('match').records.map(r=>r.Id),['new','old']);
});
test('100-result cap includes accurate count and JSON-safe journal DTO',()=>{
 const r=server(Array.from({length:125},(_,i)=>row(i,'AA0000',i))).search('aa');
 assert.equal(r.totalCount,125);assert.equal(r.limit,100);assert.equal(r.hasMore,true);assert.equal(r.records.length,100);
 assert.equal(r.records[0].Id,'124');assert.equal(r.records[99].Id,'25');
 for(const record of r.records){assert.equal(record.CheckOut,'');assert.equal(typeof record.CheckIn,'string');assert.equal(record.CreatedByName,'Employee');assert.deepEqual(Object.keys(record).sort(),Object.keys(entry).sort());}
});
test('search preserves header validation and safe read errors',()=>{
 for(const field of headers)assert.throws(()=>server([],{headers:headers.filter(h=>h!==field)}).search('x'),/стовпець/);
 assert.throws(()=>server([],{headers:[...headers,'Plate']}).search('x'),/дублюватися/);
 assert.throws(()=>server([],{error:true}).search('x'),e=>!/PRIVATE/.test(e.message));
 assert.throws(()=>server().search(null),/рядком/);
});
test('client debounces and sends only the latest normalized query',()=>{
 const c=journalClient();c.input('a');c.input('АХ 00');assert.equal(c.requests.some(r=>r.name==='search'),false);
 c.tick();assert.equal(c.requests.filter(r=>r.name==='search').length,1);assert.equal(c.latest('search').query,'AX00');
 c.latest('search').runner.success(response([entry]));assert.equal(journalCards(c).length,1);
});
test('late successes and failures are ignored even during debounce',()=>{
 const c=journalClient();const initial=c.latest('journal');c.input('AA');initial.runner.success([entry]);assert.equal(journalCards(c).length,0);
 c.tick();const old=c.latest('search');c.input('BB');old.runner.success(response([entry]));old.runner.failure({message:'late'});
 assert.equal(c.elements['journal-status'].dataset.state,'pending');c.tick();c.latest('search').runner.success(response([{...entry,Plate:'BB'}]));
 old.runner.success(response([]));assert.equal(journalCards(c)[0].children[0].children[0].children[0].textContent,'BB');
});
test('clearing input restores recent journal and cancels pending search',()=>{
 const c=journalClient();c.input('AA');c.input(' ');c.tick();assert.equal(c.requests.some(r=>r.name==='search'),false);
 assert.equal(c.requests.filter(r=>r.name==='journal').length,2);c.latest('journal').runner.success([]);assert.match(c.elements['journal-status'].textContent,/порожній/);
});
test('client displays cap notification, empty results and neutral CheckOut',()=>{
 const c=journalClient();c.input('AA');c.tick();c.latest('search').runner.success(response(Array.from({length:30},(_,i)=>({...entry,Id:'entry'+i})),125));
 assert.match(c.elements['journal-status'].textContent,/125.*30/);assert.equal(journalCards(c)[0].children[3].children[1].children[0].textContent,'Вибуття');
 c.input('none');c.tick();c.latest('search').runner.success(response([]));assert.match(c.elements['journal-status'].textContent,/не знайдено/);
});
test('manual refresh cancels debounce and searches current input once',()=>{
 const c=journalClient();c.input('AA');c.elements['refresh-journal'].handlers.click();c.tick();assert.equal(c.requests.filter(r=>r.name==='search').length,1);
});

test('default search mode hides registration and employee controls and prevents submit even if button is enabled',()=>{
 const c=journalClient();c.loadEmployees();c.input('AA');c.elements['employee-select'].value='1';
 assert.equal(c.elements['employee-controls'].hidden,true);assert.equal(c.elements['register-parking'].hidden,true);
 assert.equal(c.elements['employee-select'].required,false);assert.equal(c.elements['parking-plate'].required,false);
 assert.equal(c.elements['mode-search'].attributes['aria-pressed'],'true');
 c.elements['register-parking'].disabled=false;c.submit();c.tick();
 assert.equal(c.requests.some(r=>r.name==='parking'),false);assert.ok(c.latest('search'));
});

test('room styles preserve service/button colors and meet text contrast requirements',()=>{
 assert.match(html,/.parking-card.room-low \{ color: #245B3C; background: #EAF7EF;/);
 assert.match(html,/.parking-card.room-high \{ color: #164B9B; background: #EDF4FF;/);
 assert.match(html,/.parking-card-edit[\s\S]*?color: inherit;/);
 for(const [fg,bg] of [['245B3C','EAF7EF'],['164B9B','EDF4FF'],['9A4300','EAF7EF'],['9A4300','EDF4FF'],['9A4300','FFFFFF']]){
  const lum=hex=>{const [r,g,b]=hex.match(/../g).map(v=>{const n=parseInt(v,16)/255;return n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4;});return 0.2126*r+0.7152*g+0.0722*b;};assert.ok((lum(bg)+0.05)/(lum(fg)+0.05)>=4.5);
 }
 const plateIndex=html.indexOf('id="parking-plate"');const tipsIndex=html.indexOf('id="parking-tips"');const nameIndex=html.indexOf('id="parking-full-name"');assert.ok(plateIndex<tipsIndex&&tipsIndex<nameIndex);
 assert.match(html,/id="parking-tips"[^>]*type="number"[^>]*min="0"[^>]*step="any"/);
});

const suggestionFields=['Plate','SpotId','Tips','StatedDuration','Brand','Model','FullName','Room','Phones','Notes'];
const hints=(entries={})=>Object.fromEntries(suggestionFields.map(field=>[field,entries[field]??[]]));
const hint=(value,parkingId='old-id',label=String(value))=>({value,label,parkingId});
function registrationClient(){const c=journalClient();c.loadEmployees();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);c.mode('registration');return c;}
test('registration partial input shows only vehicle numbers and debounces normalized query',()=>{
 const c=registrationClient();c.input('a');c.input('ах 0000');assert.equal(c.latest('suggestions'),undefined);c.tick();
 assert.equal(c.latest('suggestions').query,'AX0000');assert.equal(c.latest('suggestions').exactPlate,false);
 c.latest('suggestions').runner.success(hints({Plate:[hint('AX0000XA')],Tips:[hint(0)],Brand:[hint('Must stay hidden')]}));
 assert.equal(c.elements['suggestions-Plate'].hidden,false);assert.equal(c.elements['suggestions-Plate'].children[0].textContent,'AX0000XA');
 for(const field of suggestionFields.filter(f=>f!=='Plate')){assert.equal(c.elements['suggestions-'+field].hidden,true);assert.equal(c.elements['suggestions-'+field].children.length,0);}
 assert.equal(c.elements['parking-journal'].hidden,true);assert.equal(c.latest('prefill'),undefined);assertNoClientWrites(c);
});

test('registration ignores stale responses during debounce, after clearing and after mode changes',()=>{
 const c=registrationClient();c.input('AA');c.tick();const old=c.latest('suggestions');c.input('BB');old.runner.success(hints({Plate:[hint('OLD')]}));old.runner.failure({});assert.equal(c.elements['suggestions-Plate'].children.length,0);
 c.tick();c.latest('suggestions').runner.success(hints({Plate:[hint('NEW')]}));assert.equal(c.elements['suggestions-Plate'].children[0].textContent,'NEW');
 c.input('CC');c.tick();const next=c.latest('suggestions');c.input('');next.runner.success(hints({Plate:[hint('late')]}));assert.equal(c.elements['suggestions-Plate'].children.length,0);
 c.input('DD');c.mode('search');c.tick();next.runner.failure({});assert.equal(c.elements['suggestions-Plate'].hidden,true);c.latest('search').runner.success(response([entry]));assert.equal(journalCards(c).length,1);
});

test('new or unknown plates remain registerable after empty, malformed or failed suggestions',()=>{
 for(const kind of ['empty','bad','rpc']){
  const c=registrationClient();c.elements['employee-select'].value='1';c.elements['parking-room'].value='101';c.elements['parking-room'].handlers.input();c.elements['parking-tips'].value='5';c.elements['parking-full-name'].value='Manual';c.input('NEW');c.tick();
  if(kind==='empty')c.latest('suggestions').runner.success(hints());else if(kind==='bad')c.latest('suggestions').runner.success({Brand:[]});else c.latest('suggestions').runner.failure({message:'PRIVATE'});
  assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.elements['parking-full-name'].value,'Manual');assert.equal(c.elements['parking-form'].classList.contains('room-low'),true);assert.doesNotMatch(c.elements['registration-suggestions-status'].textContent,/PRIVATE/);
  c.submit();assert.equal(c.latest('parking').payload.Tips,5);assert.equal(c.latest('parking').payload.Room,'101');c.latest('parking').runner.success({Id:'new',Plate:'NEW',CheckIn:entry.CheckIn});assert.equal(c.elements['parking-tips'].value,'');assert.equal(c.elements['employee-select'].value,'1');
 }
});

test('clearing registration plate cancels debounce without reading or clearing manual fields',()=>{
 const c=registrationClient();c.elements['parking-notes'].value='Manual';c.input('AA');c.input('');c.tick();assert.equal(c.latest('suggestions'),undefined);assert.equal(c.elements['parking-notes'].value,'Manual');for(const field of suggestionFields)assert.equal(c.elements['suggestions-'+field].children.length,0);
});

test('suggestion labels are plain text and retain parkingId before any detail read',()=>{
 const c=registrationClient();c.input('AA');c.tick();c.latest('suggestions').runner.success(hints({Plate:[hint('<script>text</script>','stable-id')]}));const item=c.elements['suggestions-Plate'].children[0];assert.equal(item.textContent,'<script>text</script>');assert.equal(item.dataset.parkingId,'stable-id');assert.equal(c.latest('prefill'),undefined);assertNoClientWrites(c);
});

const detail={Plate:'АХ 0000 ХА',SpotId:2,StatedDuration:'0:30',Brand:'Brand',Model:'Model',LastName:'Last',FirstName:'',MiddleName:'Middle',Room:'101',Phones:'00123',Notes:'Note'};
function selectableSuggestionClient(entries={Plate:[hint('AX0000XA','detail-id')]}){const c=registrationClient();c.elements['employee-select'].value='1';c.input('0000');c.tick();c.latest('suggestions').runner.success(hints(entries));return c;}
function chooseHint(c,field='Plate',index=0){c.elements['suggestions-'+field].children[index].children[0].handlers.click();}
function contextClient(entries={}){const c=selectableSuggestionClient();chooseHint(c);c.latest('prefill').runner.success({...detail,Tips:999});const exact=c.latest('suggestions');assert.equal(exact.exactPlate,true);assert.equal(exact.query,'AX0000XA');exact.runner.success(hints(entries));return c;}

test('selecting a vehicle loads its latest parking and then all exact vehicle history, without writing',()=>{
 const c=selectableSuggestionClient();c.elements['parking-tips'].value='99';chooseHint(c);assert.equal(c.latest('prefill').id,'detail-id');assert.equal(c.elements['register-parking'].disabled,true);c.submit();assertNoClientWrites(c);
 c.latest('prefill').runner.success({...detail,Id:'old',CheckIn:'old',CheckOut:'old',CreatedBy:999,Tips:500});
 assert.equal(c.elements['parking-plate'].value,detail.Plate);assert.equal(c.elements['parking-spot-select'].value,'2');assert.equal(c.elements['parking-full-name'].value,'Last Middle');assert.equal(c.elements['parking-tips'].value,'');
 for(const field of ['StatedDuration','Brand','Model','Room','Phones','Notes'])assert.equal(c.elements['parking-'+field.toLowerCase()].value,detail[field]);
 assert.equal(c.latest('suggestions').query,'AX0000XA');assert.equal(c.latest('suggestions').exactPlate,true);assert.equal(c.elements['suggestions-Plate'].hidden,true);assertNoClientWrites(c);
 c.latest('suggestions').runner.success(hints({Brand:[hint('Brand','latest'),hint('OlderBrand','older')],Room:[hint('101')]}));assert.equal(c.elements['suggestions-Brand'].hidden,false);assert.equal(c.elements['suggestions-Brand'].children.length,2);assert.equal(c.elements['suggestions-Notes'].hidden,true);
 c.elements['parking-brand'].value='Edited';c.submit();assert.equal(c.latest('parking').payload.Brand,'Edited');assert.equal(c.latest('parking').payload.Plate,'AX0000XA');assert.equal(c.latest('parking').payload.Tips,null);assert.equal('Id' in c.latest('parking').payload,false);assert.equal('CheckOut' in c.latest('parking').payload,false);
});

test('alternative field selection changes only that field and never reads or writes a whole record',()=>{
 const values={SpotId:2,Tips:0,StatedDuration:'2:30',Brand:'Alternative',Model:'AlternativeModel',FullName:'Other Person',Room:'701',Phones:'555',Notes:'Other note'};
 for(const field of Object.keys(values)){
  const c=contextClient({[field]:[hint(values[field],'different-record',field==='SpotId'?'Second':String(values[field]))]});
  c.elements['parking-brand'].value='ManualBrand';c.elements['parking-model'].value='ManualModel';c.elements['parking-tips'].value='9';const ids=['parking-plate','parking-spot-select','parking-tips','parking-statedduration','parking-brand','parking-model','parking-full-name','parking-room','parking-phones','parking-notes'];const before=Object.fromEntries(ids.map(id=>[id,c.elements[id].value]));const reads=c.requests.length;
  chooseHint(c,field);const target=field==='SpotId'?'parking-spot-select':field==='FullName'?'parking-full-name':'parking-'+field.toLowerCase();
  for(const id of ids)assert.equal(c.elements[id].value,id===target?String(values[field]):before[id]);assert.equal(c.requests.length,reads);assert.equal(c.elements['suggestions-'+field].hidden,false);assertNoClientWrites(c);
  if(field==='Room')assert.equal(c.elements['parking-form'].classList.contains('room-high'),true);
 }
});

test('Tips including zero are copied only after explicitly choosing the Tips option',()=>{
 for(const amount of [0,12.75]){const c=contextClient({Tips:[hint(amount)],Brand:[hint('Alternative')]});assert.equal(c.elements['parking-tips'].value,'');chooseHint(c,'Brand');assert.equal(c.elements['parking-tips'].value,'');chooseHint(c,'Tips');assert.equal(c.elements['parking-tips'].value,String(amount));c.submit();assert.equal(c.latest('parking').payload.Tips,amount);}
});

test('manual plate changes invalidate exact history and old option handlers without clearing other fields',()=>{
 const c=contextClient({Room:[hint('701')]});const stale=c.elements['suggestions-Room'].children[0].children[0];c.elements['parking-notes'].value='Manual';c.elements['parking-tips'].value='12';c.input('NEW');stale.handlers.click();assert.equal(c.elements['parking-room'].value,'101');assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.elements['parking-tips'].value,'12');assert.equal(c.elements['suggestions-Room'].hidden,true);c.tick();assert.equal(c.latest('suggestions').query,'NEW');assert.equal(c.latest('suggestions').exactPlate,false);
});

test('late exact-history success and failure cannot restore context after plate changes',()=>{
 const c=selectableSuggestionClient();chooseHint(c);c.latest('prefill').runner.success(detail);const old=c.latest('suggestions');c.input('OTHER');old.runner.success(hints({Room:[hint('999')]}));old.runner.failure({});assert.equal(c.elements['suggestions-Room'].children.length,0);assert.equal(c.elements['parking-room'].value,'101');c.tick();assert.equal(c.latest('suggestions').exactPlate,false);
});

test('detail errors, mismatched plate and malformed response preserve inputs and allow retry',()=>{
 for(const kind of ['missing','rpc','bad','wrong-plate']){const c=selectableSuggestionClient();c.elements['parking-notes'].value='Manual';chooseHint(c);if(kind==='bad')c.latest('prefill').runner.success({Plate:'bad'});else if(kind==='wrong-plate')c.latest('prefill').runner.success({...detail,Plate:'OTHER'});else c.latest('prefill').runner.failure({message:kind==='missing'?'Запис паркування не знайдено.':'PRIVATE'});assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.elements['parking-status'].dataset.state,'error');assert.doesNotMatch(c.elements['parking-status'].textContent,/PRIVATE/);chooseHint(c);assert.equal(c.requests.filter(r=>r.name==='prefill').length,2);c.latest('prefill').runner.success(detail);assert.equal(c.latest('suggestions').exactPlate,true);}
});

test('only the latest vehicle selection can autofill even when earlier callbacks arrive later',()=>{
 const c=selectableSuggestionClient({Plate:[hint('AX0000XA','first'),hint('OTHER','second')]});chooseHint(c);const old=c.latest('prefill');chooseHint(c,'Plate',1);assert.equal(c.latest('prefill').id,'second');c.latest('prefill').runner.success({...detail,Plate:'OTHER',Brand:'Latest'});old.runner.success(detail);old.runner.failure({});assert.equal(c.elements['parking-brand'].value,'Latest');assert.equal(c.latest('suggestions').query,'OTHER');
});

test('plate edits, manual field edits, mode switches and submission cancel pending detail autofill',()=>{
 for(const action of ['plate','field','mode','submit']){const c=selectableSuggestionClient();chooseHint(c);const pending=c.latest('prefill');if(action==='plate')c.input('NEW');if(action==='field'){c.elements['parking-notes'].value='Edited';c.elements['parking-notes'].handlers.input();}if(action==='mode')c.mode('search');if(action==='submit'){c.input('NEW');c.submit();assert.equal(c.latest('parking').payload.Plate,'NEW');}pending.runner.success(detail);pending.runner.failure({});assert.notEqual(c.elements['parking-brand'].value,detail.Brand);if(action==='field')assert.equal(c.elements['parking-notes'].value,'Edited');}
});

test('empty optional values and unavailable historical spots remain safe during vehicle autofill',()=>{
 const c=selectableSuggestionClient();chooseHint(c);const empty={...detail,SpotId:null};for(const field of Object.keys(empty))if(!['Plate','SpotId'].includes(field))empty[field]='';c.latest('prefill').runner.success(empty);assert.equal(c.elements['parking-spot-select'].value,'');assert.equal(c.elements['parking-full-name'].value,'');assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);
 const d=selectableSuggestionClient();chooseHint(d);d.latest('prefill').runner.success({...detail,SpotId:999});assert.match(d.elements['parking-status'].textContent,/недоступне/);d.latest('suggestions').runner.success(hints({SpotId:[hint(999,'old','Missing')]}));chooseHint(d,'SpotId');assert.equal(d.elements['parking-spot-select'].value,'');assert.equal(d.latest('parking'),undefined);
});

test('spot loading blocks vehicle autofill temporarily and employee loading cannot enable pending registration',()=>{
 const c=journalClient();c.mode('registration');c.input('AA');c.tick();c.latest('suggestions').runner.success(hints({Plate:[hint('AX0000XA')]}));chooseHint(c);assert.equal(c.latest('prefill'),undefined);assert.match(c.elements['parking-status'].textContent,/Дочекайтеся/);c.latest('spots').runner.success([{Id:2,Name:'Second'}]);chooseHint(c);c.loadEmployees();assert.equal(c.elements['register-parking'].disabled,true);c.latest('prefill').runner.success(detail);assert.equal(c.elements['register-parking'].disabled,false);
});

test('switching search and registration preserves exact vehicle context and manually edited values',()=>{
 const c=contextClient({Brand:[hint('Alternative')]});c.elements['parking-model'].value='Edited';c.mode('search');c.latest('search').runner.success(response([entry]));assert.equal(journalCards(c).length,1);c.mode('registration');assert.equal(c.elements['parking-model'].value,'Edited');assert.equal(c.elements['employee-select'].value,'1');assert.equal(c.latest('suggestions').exactPlate,true);assert.equal(c.latest('suggestions').query,'AX0000XA');
});

test('successful creation clears vehicle context and rejects pending exact-history callbacks',()=>{
 const c=selectableSuggestionClient();chooseHint(c);c.latest('prefill').runner.success(detail);const pending=c.latest('suggestions');c.submit();assert.equal(c.latest('parking').payload.Plate,'AX0000XA');c.latest('parking').runner.success({Id:'new',Plate:'AX0000XA',CheckIn:entry.CheckIn});pending.runner.success(hints({Brand:[hint('late')]}));pending.runner.failure({});for(const field of suggestionFields){assert.equal(c.elements['suggestions-'+field].children.length,0);assert.equal(c.elements['suggestions-'+field].hidden,true);}assert.equal(c.elements['employee-select'].value,'1');c.input('NEXT');c.tick();assert.equal(c.latest('suggestions').exactPlate,false);
});

test('manual numeric and Room validation remains active without a selected history vehicle',()=>{
 const c=registrationClient();c.elements['employee-select'].value='1';c.input('NEW');c.elements['parking-tips'].value='-1';c.submit();assert.equal(c.latest('parking'),undefined);c.elements['parking-room'].value='101';c.elements['parking-room'].handlers.input();assert.equal(c.elements['parking-form'].classList.contains('room-low'),true);c.elements['parking-tips'].value='0';c.submit();assert.equal(c.latest('parking').payload.Tips,0);
});

const editData={...detail,Id:entry.Id,Tips:0};
function editClient(records=[entry]){const c=journalClient();c.loadEmployees();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);c.elements['employee-select'].value='1';c.latest('journal').runner.success(records);return c;}
function clickEdit(c,index=0){journalCards(c)[index].children[0].children[0].handlers.click();}
function assertNoClientWrites(c){assert.equal(c.latest('parking'),undefined);assert.equal(c.latest('update'),undefined);}
test('edit button loads the chosen Id into the existing form, hides create/suggestions and never writes',()=>{
 const c=editClient();const button=journalCards(c)[0].children[0].children[0];assert.equal(button.attributes['aria-label'],'Редагувати паркування '+entry.Plate);assert.equal(button.type,'button');clickEdit(c);assert.equal(c.latest('readEdit').id,entry.Id);assertNoClientWrites(c);
 c.latest('readEdit').runner.success(editData);assert.equal(c.elements['parking-operation-heading'].textContent,'Редагування паркування');assert.equal(c.elements['parking-journal'].hidden,true);assert.equal(c.elements['cancel-parking-edit'].hidden,false);assert.equal(c.elements['parking-edit-help'].hidden,false);
 assert.equal(c.elements['parking-plate'].value,detail.Plate);assert.equal(c.elements['parking-full-name'].value,'Last Middle');assert.equal(c.elements['parking-tips'].value,'0');assert.equal(c.elements['parking-spot-select'].value,'2');assert.equal(c.elements['parking-statedduration'].value,'0:30');
 for(const field of ['Brand','Model','Room','Phones','Notes']){assert.equal(c.elements['parking-'+field.toLowerCase()].value,detail[field]);assert.equal(c.elements['parking-'+field.toLowerCase()].disabled,false);}
 assert.equal(c.elements['parking-form'].classList.contains('room-low'),true);assert.equal(c.elements['register-parking'].hidden,true);assert.equal(c.elements['register-parking'].disabled,true);assert.equal(c.elements['employee-controls'].hidden,true);
 for(const field of suggestionFields)assert.equal(c.elements['suggestions-'+field].hidden,true);
 c.elements['register-parking'].disabled=false;c.submit();assertNoClientWrites(c);
 c.elements['parking-plate'].value='EDITED';c.elements['parking-plate'].handlers.input();c.tick();assert.equal(c.latest('suggestions'),undefined);assertNoClientWrites(c);
 c.loadEmployees();assert.equal(c.elements['register-parking'].disabled,true);
});
test('empty nullable edit values display blank and unavailable SpotId remains visible without data loss',()=>{
 const c=editClient();clickEdit(c);c.latest('readEdit').runner.success({...editData,Tips:null,SpotId:null,Room:''});assert.equal(c.elements['parking-tips'].value,'');assert.equal(c.elements['parking-spot-select'].value,'');assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);
 const d=editClient();clickEdit(d);d.latest('readEdit').runner.success({...editData,SpotId:999});assert.equal(d.elements['parking-spot-select'].value,'999');assert.ok(d.elements['parking-spot-select'].children.some(option=>option.value==='999'));assert.match(d.elements['parking-status'].textContent,/відсутнє/);assertNoClientWrites(d);
});
test('cancel edit clears all editable values, retains employee and restores ordinary create flow',()=>{
 const c=editClient();clickEdit(c);const old=c.latest('readEdit');old.runner.success({...editData,SpotId:999});c.elements['cancel-parking-edit'].handlers.click();
 for(const id of ['parking-plate','parking-full-name','parking-tips','parking-spot-select','parking-statedduration','parking-brand','parking-model','parking-room','parking-phones','parking-notes'])assert.equal(c.elements[id].value,'');
 assert.equal(c.elements['employee-select'].value,'1');assert.equal(c.elements['register-parking'].hidden,false);assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.elements['cancel-parking-edit'].hidden,true);assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);assert.equal(c.elements['parking-operation-heading'].textContent,'Реєстрація паркування');
 assert.equal(c.elements['parking-spot-select'].children.some(option=>option.value==='999'),false);old.runner.success(editData);assert.equal(c.elements['parking-plate'].value,'');assertNoClientWrites(c);
 c.input('NEW');c.submit();assert.equal(c.latest('parking').payload.Plate,'NEW');assert.equal(c.latest('update'),undefined);
});
test('edit draft survives search query changes and returns to the same stored identity',()=>{
 const c=editClient();c.input('AA');c.tick();c.latest('search').runner.success(response([entry]));clickEdit(c);c.latest('readEdit').runner.success(editData);
 c.input('EDITED');c.elements['parking-notes'].value='Draft';c.elements['parking-tips'].value='12.75';c.elements['parking-full-name'].value='Edited Name';c.elements['parking-room'].value=' ';c.elements['parking-room'].handlers.input();
 c.mode('search');assert.equal(c.elements['parking-plate'].value,'AA');c.input('BB');c.tick();c.latest('search').runner.success(response([entry,{...entry,Id:'another'}]));clickEdit(c,1);assert.match(c.elements['journal-status'].textContent,/Уже відкрито/);assert.equal(c.requests.filter(r=>r.name==='readEdit').length,1);
 clickEdit(c,0);assert.equal(c.elements['parking-plate'].value,'EDITED');assert.equal(c.elements['parking-notes'].value,'Draft');assert.equal(c.elements['parking-full-name'].value,'Edited Name');assert.equal(c.elements['parking-tips'].value,'12.75');assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);assert.equal(c.elements['register-parking'].hidden,true);assertNoClientWrites(c);
 c.mode('search');assert.equal(c.elements['parking-plate'].value,'BB');c.mode('registration');assert.equal(c.elements['parking-notes'].value,'Draft');assertNoClientWrites(c);
});
test('late edit reads are ignored after query edits, manual changes or switching mode',()=>{
 for(const action of ['plate','field','mode']){const c=editClient();clickEdit(c);const pending=c.latest('readEdit');if(action==='plate')c.input('NEW');if(action==='field'){c.elements['parking-notes'].value='Manual';c.elements['parking-notes'].handlers.input();}if(action==='mode')c.mode('registration');pending.runner.success(editData);pending.runner.failure({});assert.notEqual(c.elements['parking-plate'].value,detail.Plate);assert.notEqual(c.elements['parking-operation-heading'].textContent,'Редагування паркування');assertNoClientWrites(c);}
});
test('only newest card selection opens editing and stale journal responses cannot replace the state',()=>{
 const c=editClient([entry,{...entry,Id:'another'}]);const oldJournal=c.latest('journal');clickEdit(c,0);const first=c.latest('readEdit');clickEdit(c,1);c.latest('readEdit').runner.success({...editData,Id:'another',Plate:'ANOTHER'});first.runner.success(editData);first.runner.failure({});oldJournal.runner.success([]);oldJournal.runner.failure({});assert.equal(c.elements['parking-plate'].value,'ANOTHER');assert.equal(c.elements['parking-operation-heading'].textContent,'Редагування паркування');assertNoClientWrites(c);
});
test('edit read failure or wrong DTO/Id leaves search and allows retry without writing',()=>{
 for(const kind of ['missing','rpc','bad','wrong-id']){const c=editClient();clickEdit(c);if(kind==='missing')c.latest('readEdit').runner.failure({message:'Запис паркування не знайдено.'});else if(kind==='rpc')c.latest('readEdit').runner.failure({message:'PRIVATE'});else c.latest('readEdit').runner.success(kind==='bad'?{Id:entry.Id}: {...editData,Id:'wrong'});assert.equal(c.elements['parking-journal'].hidden,false);assert.equal(c.elements['journal-status'].dataset.state,'error');assert.doesNotMatch(c.elements['journal-status'].textContent,/PRIVATE/);assertNoClientWrites(c);clickEdit(c);assert.equal(c.requests.filter(r=>r.name==='readEdit').length,2);c.latest('readEdit').runner.success(editData);assert.equal(c.elements['parking-operation-heading'].textContent,'Редагування паркування');}
});
test('edit waits for spot directory, and stale detached edit buttons cannot trigger reads',()=>{
 const c=journalClient();c.latest('journal').runner.success([entry]);clickEdit(c);assert.equal(c.latest('readEdit'),undefined);assert.match(c.elements['journal-status'].textContent,/Дочекайтеся/);c.latest('spots').runner.success([{Id:2,Name:'Second'}]);const button=journalCards(c)[0].children[0].children[0];c.input('NEW');button.handlers.click();assert.equal(c.latest('readEdit'),undefined);
});


function openEditForSave(data=editData, options={}) {
 const c=journalClient(options);c.loadEmployees();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);c.elements['employee-select'].value='1';c.latest('journal').runner.success([entry]);clickEdit(c);c.latest('readEdit').runner.success(data);return c;
}
const saveEdit=c=>c.elements['save-parking-edit'].handlers.click();
const editableInputIds=['parking-plate','parking-spot-select','parking-tips','parking-full-name','parking-statedduration','parking-brand','parking-model','parking-room','parking-phones','parking-notes'];

test('built HTML supplies every literal client element, including explicit non-submit edit actions',()=>{
 const source=fs.readFileSync(path.join(root,'src/client/ts/main.ts'),'utf8');
 for(const match of source.matchAll(/document\.getElementById\('([^']+)'\)/g))assert.ok(html.includes('id="'+match[1]+'"'), 'Missing actual HTML element: '+match[1]);
 for(const id of ['save-parking-edit','cancel-parking-edit'])assert.match(html,new RegExp('<button[^>]*id="'+id+'"[^>]*type="button"[^>]*hidden'));
 assert.doesNotMatch(html,/Збереження змін наразі недоступне/);
 const c=journalClient();assert.equal(c.elements['save-parking-edit'].hidden,true);saveEdit(c);assertNoClientWrites(c);
});

test('save forms complete whitelisted update DTO with stable Id, normalized Plate and edited values',()=>{
 const c=openEditForSave();assert.equal(c.elements['save-parking-edit'].hidden,false);
 c.input('ах 0000 ха');c.elements['parking-tips'].value='12.75';c.elements['parking-full-name'].value=' New First Middle ';
 for(const field of ['brand','model','room','phones','notes','statedduration'])c.elements['parking-'+field].value='edited '+field;
 c.submit();assertNoClientWrites(c);saveEdit(c);
 assert.deepEqual(JSON.parse(JSON.stringify(c.latest('update').payload)),{Id:entry.Id,Plate:'AX0000XA',SpotId:2,Tips:12.75,FullName:'New First Middle',Brand:'edited brand',Model:'edited model',Room:'edited room',Phones:'edited phones',Notes:'edited notes',StatedDuration:'edited statedduration'});
 assert.equal(c.latest('parking'),undefined);assert.equal(c.elements['parking-plate'].value,'AX0000XA');
});

test('save retains zero, fractional or blank Tips and explicit blank optional values',()=>{
 for(const [input,expected] of [['0',0],['12.75',12.75],['',null]]){
  const c=openEditForSave({...editData,Tips:null});c.elements['parking-tips'].value=input;c.elements['parking-spot-select'].value='';c.elements['parking-full-name'].value='';
  for(const field of ['brand','model','room','phones','notes','statedduration'])c.elements['parking-'+field].value='';saveEdit(c);
  const p=c.latest('update').payload;assert.equal(p.Tips,expected);assert.equal(p.SpotId,null);assert.equal(p.FullName,'');for(const f of ['Brand','Model','Room','Phones','Notes','StatedDuration'])assert.equal(p[f],'');
 }
 const c=openEditForSave();saveEdit(c);assert.equal(c.latest('update').payload.StatedDuration,'0:30');
});

test('client rejects empty Plate, bad Tips, invalid SpotId and long names before update',()=>{
 for(const [id,value,badInput] of [['parking-plate','  '],['parking-tips','-1'],['parking-tips','text'],['parking-tips','Infinity'],['parking-tips','',true],['parking-spot-select','999'],['parking-spot-select','2.5'],['parking-full-name','One Two Three Four']]){
  const c=openEditForSave();c.elements[id].value=value;if(badInput)c.elements[id].validity.badInput=true;saveEdit(c);assertNoClientWrites(c);assert.equal(c.elements['parking-status'].dataset.state,'error');assert.equal(c.elements['save-parking-edit'].disabled,false);
 }
});

test('pending save blocks all editable inputs, cancellation, mode switching and duplicate calls',()=>{
 const c=openEditForSave();saveEdit(c);const pending=c.latest('update');
 for(const id of editableInputIds)assert.equal(c.elements[id].disabled,true,id);
 for(const id of ['save-parking-edit','cancel-parking-edit','mode-search','mode-registration'])assert.equal(c.elements[id].disabled,true,id);
 assert.equal(c.elements['save-parking-edit'].attributes['aria-busy'],'true');
 saveEdit(c);c.submit();c.elements['cancel-parking-edit'].handlers.click();c.mode('search');c.mode('registration');
 assert.equal(c.requests.filter(r=>r.name==='update').length,1);assert.equal(c.elements['parking-operation-heading'].textContent,'Редагування паркування');assert.equal(c.elements['parking-plate'].value,'AX0000XA');assert.equal(c.latest('parking'),undefined);
 pending.runner.failure({message:'Оновлення зайняте іншим запитом. Спробуйте ще раз.'});
 for(const id of editableInputIds)assert.equal(c.elements[id].disabled,false,id);assert.equal(c.elements['cancel-parking-edit'].disabled,false);assert.equal(c.elements['mode-search'].disabled,false);
});

test('successful save clears edit fields, retains employee, refreshes journal and permits ordinary creation',()=>{
 const c=openEditForSave();const before=c.requests.filter(r=>r.name==='journal').length;saveEdit(c);const pending=c.latest('update');pending.runner.success({Id:entry.Id,Plate:'UPDATED',Updated:true});
 for(const id of editableInputIds)assert.equal(c.elements[id].value,'',id);
 assert.equal(c.elements['employee-select'].value,'1');assert.equal(c.elements['parking-operation-heading'].textContent,'Реєстрація паркування');assert.equal(c.elements['save-parking-edit'].hidden,true);assert.equal(c.elements['cancel-parking-edit'].hidden,true);assert.equal(c.elements['register-parking'].hidden,false);assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);assert.equal(c.elements['parking-status'].dataset.state,'success');assert.match(c.elements['parking-status'].textContent,/збережено/);
 assert.equal(c.requests.filter(r=>r.name==='journal').length,before+1);c.latest('journal').runner.success([{...entry,Plate:'UPDATED'}]);assert.equal(journalCards(c)[0].children[0].children[0].children[0].textContent,'UPDATED');
 pending.runner.failure({});pending.runner.success({Id:entry.Id,Plate:'UPDATED',Updated:true});assert.equal(c.elements['parking-status'].dataset.state,'success');assert.equal(c.requests.filter(r=>r.name==='journal').length,before+1);
 c.input('NEW');c.submit();assert.equal(c.latest('parking').payload.Plate,'NEW');assert.equal(c.requests.filter(r=>r.name==='update').length,1);
});

test('controlled save errors preserve draft and Id, allow manual retry and ignore callbacks from previous attempt',()=>{
 const c=openEditForSave();c.input('EDITED');c.elements['parking-notes'].value='Keep this';saveEdit(c);const first=c.latest('update');first.runner.failure({message:'Error: Запис паркування не знайдено.'});
 assert.match(c.elements['parking-status'].textContent,/не знайдено/);assert.equal(c.elements['parking-plate'].value,'EDITED');assert.equal(c.elements['parking-notes'].value,'Keep this');assert.equal(c.elements['parking-tips'].value,'0');assert.equal(c.elements['parking-form'].classList.contains('room-low'),true);assert.equal(c.elements['save-parking-edit'].disabled,false);
 c.elements['parking-notes'].value='Retried';saveEdit(c);const retry=c.latest('update');assert.equal(retry.payload.Id,entry.Id);assert.equal(retry.payload.Notes,'Retried');
 first.runner.success({Id:entry.Id,Plate:'STALE',Updated:true});first.runner.failure({});assert.equal(c.elements['parking-status'].dataset.state,'pending');assert.equal(c.elements['parking-notes'].value,'Retried');retry.runner.success({Id:entry.Id,Plate:'EDITED',Updated:true});assert.equal(c.elements['parking-status'].dataset.state,'success');
});

test('unknown failures, malformed acknowledgments and synchronous failures warn of uncertain save without retry',()=>{
 for(const kind of ['network','malformed','wrong-id','sync']){
  const c=openEditForSave(editData,{updateThrows:kind==='sync'});saveEdit(c);const pending=c.latest('update');if(kind==='network')pending.runner.failure({message:'PRIVATE'});else if(kind!=='sync')pending.runner.success(kind==='wrong-id'?{Id:'wrong',Plate:'AA',Updated:true}:{Id:entry.Id,Updated:false});
  assert.match(c.elements['parking-status'].textContent,/Зміни могли зберегтися/);assert.doesNotMatch(c.elements['parking-status'].textContent,/PRIVATE/);assert.equal(c.elements['parking-plate'].value,'AX0000XA');assert.equal(c.elements['save-parking-edit'].disabled,false);assert.equal(c.requests.filter(r=>r.name==='update').length,1);assert.equal(c.latest('parking'),undefined);
 }
});

test('partial server write warning preserves edit and cancellation remains available after failed save',()=>{
 const c=openEditForSave();saveEdit(c);c.latest('update').runner.failure({message:'Не вдалося завершити оновлення. Частину полів могло бути змінено. Перевірте запис перед повторною спробою.'});assert.match(c.elements['parking-status'].textContent,/Частину полів/);assert.equal(c.elements['parking-plate'].value,'AX0000XA');c.elements['cancel-parking-edit'].handlers.click();assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.elements['save-parking-edit'].hidden,true);assert.equal(c.elements['register-parking'].hidden,false);
});


test('employee directory arriving during edit save remains usable for the next registration',()=>{
 const c=journalClient();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);c.latest('journal').runner.success([entry]);clickEdit(c);c.latest('readEdit').runner.success(editData);saveEdit(c);c.loadEmployees();c.elements['employee-select'].value='1';c.latest('update').runner.success({Id:entry.Id,Plate:'AX0000XA',Updated:true});assert.equal(c.elements['employee-select'].disabled,false);c.input('NEW');c.submit();assert.equal(c.latest('parking').payload.EmployeeId,1);
});


test('compact card has four rows, zero Tips, spot edit action, names, phones and Ukrainian planned time',()=>{
 const c=editClient();c.latest('journal').runner.success([{...entry,SpotId:2,SpotName:'Second',Tips:0,LastName:'Last',FirstName:'First',MiddleName:'Middle',Phones:'+000000000000',StatedDuration:'0:30',Room:'101'}]);
 const card=journalCards(c)[0];assert.equal(card.children.length,4);assert.equal(card.classList.contains('room-low'),true);
 const [first,vehicleRow,second,third]=card.children;assert.equal(first.children[0].children[0].textContent,entry.Plate);assert.equal(first.children[0].children[1].textContent,'Second');assert.equal(first.children[1].textContent,'0');assert.equal(first.children[2].textContent,'24.11 10:00');assert.equal(second.children[0].textContent,'Last First Middle');assert.equal(second.children[1].textContent,'23:30');assert.equal(second.children[1].classList.contains('parking-card-overdue'),true);assert.equal(third.children[0].textContent,'+000000000000');assert.equal(third.children[1].children[0].textContent,'Вибуття');assert.equal(vehicleRow.children[1].textContent,'24:00');
 assert.equal(card.textContent.includes('Паркувальник:'),false);assert.equal(card.textContent.includes('Реєстрація:'),false);clickEdit(c);assert.equal(c.latest('readEdit').id,entry.Id);assertNoClientWrites(c);
});

test('elapsed timer advances open stays without RPC and keeps completed durations fixed',()=>{
 const c=editClient();c.latest('journal').runner.success([{...entry,Id:'open'}, {...entry,Id:'closed',CheckOut:'2026-11-24T08:30:00Z'}]);
 const duration=index=>journalCards(c)[index].children[1].children[1];
 assert.equal(duration(0).textContent,'24:00');assert.equal(duration(0).classList.contains('stay-days'),false);assert.equal(duration(1).textContent,'00:30');
 const before=c.requests.length;c.minute();assert.equal(duration(0).textContent,'1 доба');assert.equal(duration(0).classList.contains('stay-days'),true);assert.equal(duration(1).textContent,'00:30');assert.equal(c.requests.length,before);
 assert.equal(journalCards(c)[1].children[3].children[1].children[0].textContent,'24.11 10:30');assert.equal(entry.CheckOut,'');
 c.mode('registration');const count=c.requests.length;c.minute();assert.equal(c.requests.length,count);assert.equal(journalCards(c).length,0);
});

test('Room categories apply per card and immediately to create/edit forms without changing service controls',()=>{
 const c=editClient();c.latest('journal').runner.success(['101','601','','suite','600'].map((Room,i)=>({...entry,Id:String(i),Room})));
 const cards=journalCards(c);assert.equal(cards[0].classList.contains('room-low'),true);assert.equal(cards[1].classList.contains('room-high'),true);for(const index of [2,3,4])assert.equal(cards[index].className,'parking-card');
 c.mode('registration');for(const [Room,category] of [['101','room-low'],[' 601 ','room-high'],['',''],['  ',''],['suite',''],['600','']]){c.elements['parking-room'].value=Room;c.elements['parking-room'].handlers.input();for(const name of ['room-low','room-high'])assert.equal(c.elements['parking-form'].classList.contains(name),name===category);}
 c.mode('search');c.latest('journal').runner.success([entry]);clickEdit(c);c.latest('readEdit').runner.success({...editData,Room:'701'});assert.equal(c.elements['parking-form'].classList.contains('room-high'),true);assert.equal(c.elements['parking-form'].classList.contains('room-low'),false);
});

test('compact card omits blank tips/name/phone/plan and keeps malformed durations as data without a computed plan',()=>{
 for(const StatedDuration of ['', 'tomorrow', '0:99']){const c=editClient();c.latest('journal').runner.success([{...entry,StatedDuration}]);const card=journalCards(c)[0];assert.equal(card.children[0].children[1].textContent,'');assert.equal(card.children[2].children[0].textContent,'');assert.equal(card.children[2].children[1].textContent,'');assert.equal(card.children[3].children[0].textContent,'');}
});

test('expanded journal DTO reads reordered headers and display durations, resolves spot name and preserves Sheets',()=>{
 const h=[...headers].reverse();const values={Id:'stable',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,Room:701,SpotId:2,Tips:0,LastName:'Last',FirstName:'First',MiddleName:'Middle',Phones:'00123',StatedDuration:new Date('1899-12-30T00:30:00Z')};
 const raw=h.map(k=>values[k]);const displayed=[h,h.map(k=>k==='StatedDuration'?'0:30':String(values[k]??''))];const s=server([raw],{headers:h,displayed});
 for(const dto of [s.recent()[0],s.search('AA').records[0]]){assert.equal(dto.Id,'stable');assert.equal(dto.SpotId,2);assert.equal(dto.SpotName,'Second');assert.equal(dto.Tips,0);assert.equal(dto.StatedDuration,'0:30');assert.equal(dto.Phones,'00123');assert.equal(dto.Room,'701');assert.equal(dto.LastName,'Last');assert.equal(dto.FirstName,'First');assert.equal(dto.MiddleName,'Middle');assert.doesNotMatch(JSON.stringify(dto),/1899/);}
});

test('unknown spot uses key fallback; empty journal fields retain explicit null/string transport types',()=>{
 const values={Id:'stable',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,SpotId:999};const dto=server([headers.map(k=>values[k]??'')]).recent()[0];assert.equal(dto.SpotName,'Паркомісце #999');assert.equal(dto.Tips,'');for(const field of ['StatedDuration','LastName','FirstName','MiddleName','Room','Phones'])assert.equal(dto[field],'');
 const empty=server([row('empty','AA')]).recent()[0];assert.equal(empty.SpotId,'');assert.equal(empty.SpotName,'');
});

test('expanded journal headers/numeric values and directory errors fail without writes',()=>{
 const values={Id:'stable',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,SpotId:2};const data=extra=>headers.map(k=>({...values,...extra})[k]??'');
 for(const extra of [{Tips:-1},{Tips:'text'},{SpotId:2.5},{SpotId:'2'}])assert.throws(()=>server([data(extra)]).recent(),/Некоректні дані/);
 assert.throws(()=>server([data({})],{spots:[['Id','Name'],[2,'Second'],[2,'Duplicate']]}).recent(),/унікальний/);
});


for(const [raw,expected] of [['',''],[null,''],[undefined,''],[140,140],[0,0]])test('SpotId contract through repository, service, GAS wrapper and success handler: '+String(raw),()=>{
 const input={Id:'contract',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,SpotId:raw,Tips:''};const data=headers.map(field=>Object.hasOwn(input,field)?input[field]:'');
 const s=server([data],{spots:[['Id','Name'],[140,'Place 140'],[0,'Place zero']]});
 for(const dto of [s.recent()[0],s.search('AA').records[0],s.search('').records[0]]){
  const transported=JSON.parse(JSON.stringify(dto));assert.equal(Object.hasOwn(transported,'SpotId'),true);assert.equal(transported.SpotId,expected);assert.equal(transported.Tips,'');
  assert.deepEqual(Object.keys(transported).sort(),Object.keys(entry).sort());for(const field of ['Phones','StatedDuration','LastName','FirstName','MiddleName'])assert.equal(transported[field],'');
  const c=journalClient();c.latest('journal').runner.success([transported]);assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c).length,1);
  c.input('AA');c.tick();c.latest('search').runner.success(response([transported]));assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c).length,1);assertNoClientWrites(c);
 }
});

test('invalid stored SpotId fails server-side for recent and search without converting strings or fractions',()=>{
 for(const SpotId of ['140',' ',1.5,true,NaN,Infinity,{},[]]){const input={Id:'contract',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,SpotId};const s=server([headers.map(f=>Object.hasOwn(input,f)?input[f]:'')]);for(const call of [()=>s.recent(),()=>s.search('AA'),()=>s.search('')])assert.throws(call,/Некоректні дані/);}
});

test('client distinguishes missing SpotId from undefined, string or fractional value without logging actual data',()=>{
 for(const [kind,expected] of [['missing',/відсутнє поле SpotId/],['undefined',/SpotId; отримано undefined/],['string',/SpotId; отримано string/],['fraction',/SpotId; отримано number/]]){
  const record={...entry,Plate:'PRIVATE-PLATE',Id:'PRIVATE-ID',Phones:'PRIVATE-PHONE',LastName:'PRIVATE-NAME'};if(kind==='missing')delete record.SpotId;else record.SpotId=kind==='undefined'?undefined:kind==='string'?'140':1.5;
  const c=journalClient();c.latest('journal').runner.success([record]);assert.match(c.elements['journal-status'].textContent,expected);assert.equal(journalCards(c).length,0);assert.match(JSON.stringify(c.diagnosticLogs),/journal:types/);assert.doesNotMatch(JSON.stringify(c.diagnosticLogs),/PRIVATE-/);
 }
});

test('optional DTO fields retain zero and empty transport values in the newest 30 and complete search',()=>{
 const data=Array.from({length:40},(_,i)=>{const values={Id:String(i),Plate:'AA',CheckIn:new Date(Date.UTC(2026,10,1)+i*60000).toISOString(),CheckOut:'',CreatedBy:1,SpotId:i%2?140:'',Tips:i%2?0:''};return headers.map(f=>values[f]??'');});const s=server(data,{spots:[['Id','Name'],[140,'Place 140']]});
 assert.equal(s.recent().length,30);assert.equal(s.search('AA').records.length,40);assert.deepEqual(s.search('').records,s.recent());
 for(const dto of [...s.recent(),...s.search('AA').records]){assert.equal(Object.hasOwn(dto,'SpotId'),true);assert.ok(dto.SpotId===''||dto.SpotId===140);assert.ok(dto.Tips===''||dto.Tips===0);for(const f of ['Phones','StatedDuration','LastName','FirstName','MiddleName'])assert.equal(dto[f],'');}
});


for(const [SpotId,expectedType,isNull] of [['','string',false],[140,'number',false],[0,'number',false]])test('SpotId diagnostics immediately before actual global return: '+String(SpotId),()=>{
 const input={Id:'PRIVATE-ID',Plate:'PRIVATE-PLATE',CheckIn:'2026-11-24T08:00:00Z',CreatedBy:1,SpotId,Tips:'',Phones:'PRIVATE-PHONE',LastName:'PRIVATE-NAME'};
 const s=server([headers.map(f=>input[f]??'')],{spots:[['Id','Name'],[0,'Zero'],[140,'Place']]});
 for(const [operation,call] of [['getRecentParkings',()=>s.recent()],['searchParkings',()=>s.search('PRIVATE')]]){
  const result=call();const records=Array.isArray(result)?result:result.records;
  assert.equal(Object.hasOwn(records[0],'SpotId'),true);assert.equal(records[0].SpotId,SpotId);
  const diagnostic=s.serverLogs.filter(([label])=>label==='[journal:global-return]').map(([,json])=>JSON.parse(json)).at(-1);
  assert.deepEqual(diagnostic,{build:'TASK-010A.2-spotid-v1',operation,count:1,hasFirstRecord:true,hasOwnSpotId:true,spotIdType:expectedType,spotIdIsNull:isNull});
  assert.ok(s.serverLogs.some(([label,json])=>label==='[journal:entry-return]'&&JSON.parse(json).operation===operation));
 }
 assert.doesNotMatch(JSON.stringify(s.serverLogs),/PRIVATE-/);
});

test('global diagnostic distinguishes absent and null keys without repairing or mutating DTO',()=>{
 const s=server();for(const record of [{}, {SpotId:null}, {SpotId:undefined}]){
  const before=Object.getOwnPropertyDescriptors(record);s.ctx.ParkingGasHandlers.logJournalReturn_([record],'test','global-return');
  const diagnostic=JSON.parse(s.serverLogs.at(-1)[1]);assert.equal(diagnostic.hasOwnSpotId,Object.hasOwn(record,'SpotId'));assert.equal(diagnostic.spotIdType,typeof record.SpotId);assert.equal(diagnostic.spotIdIsNull,record.SpotId===null);assert.deepEqual(Object.getOwnPropertyDescriptors(record),before);
 }
});

test('empty journal diagnostics are safe',()=>{
 const s=server();assert.deepEqual(s.recent(),[]);const empty=JSON.parse(s.serverLogs.filter(([label])=>label==='[journal:global-return]').at(-1)[1]);assert.equal(empty.count,0);assert.equal(empty.hasFirstRecord,false);assert.equal(empty.hasOwnSpotId,false);assert.equal(empty.spotIdIsNull,false);assert.equal(empty.spotIdType,'undefined');

});


// Regression model of the observed version-28 omission, not a full GAS transport implementation.
function observedSpotTransport(dto){return JSON.parse(JSON.stringify(dto,(key,value)=>key==='SpotId'&&value===null?undefined:value));}
test('journal empty-string SpotId survives the observed null-property omission and renders no spot name',()=>{
 assert.equal(Object.hasOwn(observedSpotTransport({...entry,SpotId:null}),'SpotId'),false);
 for(const SpotId of ['',140,0]){
  const input={Id:'stable',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,SpotId,Tips:0};
  const s=server([headers.map(field=>input[field]??'')],{spots:[['Id','Name'],[140,'Place 140'],[0,'Place zero']]});
  for(const dto of [s.recent()[0],s.search('AA').records[0]]){
   const transported=observedSpotTransport(dto);assert.equal(Object.hasOwn(transported,'SpotId'),true);assert.equal(transported.SpotId,SpotId);
   const c=journalClient();c.latest('journal').runner.success([transported]);assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c)[0].children[0].children[0].children[1].textContent,SpotId===''?'':SpotId===140?'Place 140':'Place zero');assertNoClientWrites(c);
  }
 }
 const c=journalClient();c.latest('journal').runner.success([{...entry,SpotId:'',SpotName:'Must not display'}]);assert.equal(journalCards(c)[0].children[0].children[0].children[1].textContent,'');
});

test('journal client rejects old null SpotId and numeric strings but accepts only empty string or integer',()=>{
 for(const SpotId of [null,undefined,'140',' ',1.5]){const c=journalClient();c.latest('journal').runner.success([{...entry,SpotId}]);assert.equal(c.elements['journal-status'].dataset.state,'error');assert.equal(journalCards(c).length,0);}
});


// Model omission of null object properties while keeping the actual journal DTO unchanged.
const omitNullTransport=dto=>JSON.parse(JSON.stringify(dto,(key,value)=>value===null?undefined:value));
for(const [raw,expected] of [[null,''],['',''],[undefined,''],[0,0],[30,30],[12.5,12.5]])test('journal Tips transport preserves explicit empty or numeric amount: '+String(raw),()=>{
 const input={Id:'stable',Plate:'AA',CheckIn:'2026-11-24T08:00:00Z',CheckOut:'',CreatedBy:1,Tips:raw};
 const s=server([headers.map(f=>Object.hasOwn(input,f)?input[f]:'')]);
 for(const dto of [s.recent()[0],s.search('AA').records[0],s.search('').records[0]]){
  assert.equal(Object.hasOwn(dto,'Tips'),true);assert.equal(dto.Tips,expected);const transported=omitNullTransport(dto);assert.equal(transported.Tips,expected);assert.deepEqual(Object.keys(transported).sort(),Object.keys(entry).sort());
  for(const field of ['SpotId','SpotName','StatedDuration','LastName','FirstName','MiddleName','Room','Phones','CheckOut'])assert.equal(transported[field],'');
  for(const operation of ['journal','search']){const c=journalClient();if(operation==='search'){c.input('AA');c.tick();c.latest('search').runner.success(response([transported]));}else c.latest('journal').runner.success([transported]);assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c)[0].children[0].children[1].textContent,expected===''?'':String(expected));assertNoClientWrites(c);}
 }
});

test('all optional fields survive null-property omission in last 30 and full search without missing DTO keys',()=>{
 const amounts=['',0,30,12.5];const rows=Array.from({length:40},(_,i)=>{const input={Id:String(i),Plate:'AA',CheckIn:new Date(Date.UTC(2026,10,1)+i*60000).toISOString(),CheckOut:'',CreatedBy:1,Tips:amounts[i%amounts.length]};return headers.map(f=>input[f]??'');});const s=server(rows);const recent=s.recent(),search=s.search('AA');assert.equal(recent.length,30);assert.equal(search.records.length,40);assert.deepEqual(s.search('').records,recent);
 const c=journalClient();c.latest('journal').runner.success(omitNullTransport(recent));assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c).length,30);c.input('AA');c.tick();c.latest('search').runner.success(omitNullTransport({...search,records:search.records.slice(0,30),hasMore:true}));assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c).length,30);
 assert.equal(Object.hasOwn(omitNullTransport({...entry,Tips:null}),'Tips'),false);
});

test('journal Tips validator rejects missing, legacy null, text, negative and nonfinite values',()=>{
 for(const Tips of [null,undefined,'30',' ',-1,NaN,Infinity]){const c=journalClient();c.latest('journal').runner.success([{...entry,Tips}]);assert.equal(c.elements['journal-status'].dataset.state,'error');assert.equal(journalCards(c).length,0);}
 const c=journalClient();const record={...entry};delete record.Tips;c.latest('journal').runner.success([record]);assert.match(c.elements['journal-status'].textContent,/відсутнє поле Tips/);
});


test('minute timer changes future plan through equality to overdue without RPC or changing layout/data',()=>{
 const record={...entry,CheckIn:'2026-11-25T07:31:00Z',StatedDuration:'0:30',Room:'101'};const before=JSON.stringify(record);const c=editClient();c.latest('journal').runner.success([record]);const card=journalCards(c)[0];const planned=card.children[2].children[1];
 assert.equal(planned.textContent,'План: 25.11 10:01');assert.equal(planned.classList.contains('parking-card-overdue'),false);assert.equal(planned.attributes.datetime,'2026-11-25T08:01:00.000Z');const calls=c.requests.length;
 c.minute();assert.equal(planned.textContent,'План: 25.11 10:01');assert.equal(planned.classList.contains('parking-card-overdue'),false);
 c.minute();assert.equal(planned.textContent,'00:01');assert.equal(planned.classList.contains('parking-card-overdue'),true);assert.equal(planned.attributes.datetime,undefined);assert.equal(c.requests.length,calls);assert.equal(card.children.length,4);assert.equal(JSON.stringify(record),before);assertNoClientWrites(c);
 clickEdit(c);assert.equal(c.latest('readEdit').id,record.Id);
});

test('overdue red overrides each room text color without changing room background or completed plans',()=>{
 const c=editClient();const records=['101','701',''].map((Room,index)=>({...entry,Id:String(index),Room,CheckIn:'2026-11-25T05:00:00Z',StatedDuration:'0:25'}));records.push({...records[1],Id:'completed',CheckOut:'2026-11-25T05:10:00Z'});c.latest('journal').runner.success(records);const cards=journalCards(c);
 for(let i=0;i<3;i++){const planned=cards[i].children[2].children[1];assert.equal(planned.textContent,'02:35');assert.equal(planned.classList.contains('parking-card-overdue'),true);}
 assert.equal(cards[0].classList.contains('room-low'),true);assert.equal(cards[1].classList.contains('room-high'),true);assert.equal(cards[2].className,'parking-card');const completed=cards[3].children[2].children[1];assert.equal(completed.textContent,'План: 25.11 07:25');assert.equal(completed.classList.contains('parking-card-overdue'),false);const calls=c.requests.length;c.minute();assert.equal(completed.textContent,'План: 25.11 07:25');assert.equal(c.requests.length,calls);
 assert.match(html,/\.parking-card \.parking-card-overdue \{ color: #B42318; font-weight: 600; \}/);assert.doesNotMatch(html.match(/\.parking-card \.parking-card-overdue \{([^}]+)\}/)[1],/background/);
});


const departureRecord={...entry,CheckIn:'2026-11-25T07:00:00Z',StatedDuration:'0:30',Room:'101'};
function departureClient(options={}){const c=journalClient({confirm:true,...options});c.latest('journal').runner.success([{...departureRecord}]);return c;}
function departureButton(c,index=0){return journalCards(c)[index].children[3].children[1].children[0];}
function clickDeparture(c,index=0){departureButton(c,index).handlers.click();}

test('departure requires confirmation, cancellation does not write or change query',()=>{
 const c=departureClient({confirm:false});const button=departureButton(c);assert.equal(button.textContent,'Вибуття');assert.equal(button.type,'button');const count=c.requests.length;clickDeparture(c);assert.equal(c.confirmations.length,1);assert.equal(c.latest('checkout'),undefined);assert.equal(c.requests.length,count);assert.equal(button.disabled,false);
});

test('checkout confirms chosen Id, blocks double click and refreshes the current search after success',()=>{
 const c=departureClient();c.input(' aa 12 ');c.tick();c.latest('search').runner.success(response([{...departureRecord}]));const oldCard=journalCards(c)[0];const button=departureButton(c);clickDeparture(c);const pending=c.latest('checkout');assert.equal(pending.id,departureRecord.Id);assert.equal(button.disabled,true);clickDeparture(c);button.disabled=false;clickDeparture(c);assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);assert.equal(c.confirmations.length,1);
 const CheckOut='2026-11-25T08:05:00.000Z';pending.runner.success({Id:departureRecord.Id,CheckOut});assert.equal(c.elements['checkout-status'].dataset.state,'success');assert.equal(c.elements['parking-plate'].value,' aa 12 ');assert.equal(c.elements['mode-search'].attributes['aria-pressed'],'true');assert.equal(c.latest('search').query,'AA12');assert.equal(oldCard.children[3].children[1].children[0].attributes.datetime,CheckOut);assert.equal(oldCard.children[2].children[1].classList.contains('parking-card-overdue'),true);assert.equal(oldCard.children[2].children[1].textContent,'00:35');
 c.latest('search').runner.success(response([{...departureRecord,CheckOut}]));const card=journalCards(c)[0];const time=departureButton(c);assert.equal(time.tag,'time');assert.equal(time.handlers.click,undefined);assert.equal(card.classList.contains('room-low'),true);assert.equal(card.children[2].children[1].textContent,'00:35');assert.equal(card.children[2].children[1].classList.contains('parking-card-overdue'),true);const duration=card.children[1].children[1];assert.equal(duration.textContent,'01:05');const calls=c.requests.length;c.minute();assert.equal(duration.textContent,'01:05');assert.equal(c.requests.length,calls);assert.equal(c.latest('parking'),undefined);assert.equal(c.latest('update'),undefined);
 pending.runner.success({Id:departureRecord.Id,CheckOut});pending.runner.failure({});assert.equal(c.elements['checkout-status'].dataset.state,'success');assert.equal(c.requests.length,calls);
});

test('already checked out result informs user and refreshed card has no departure button',()=>{
 const c=departureClient();clickDeparture(c);c.latest('checkout').runner.failure({message:'Error: Вибуття оформлено раніше.'});assert.match(c.elements['checkout-status'].textContent,/оформлено раніше/);c.latest('journal').runner.success([{...departureRecord,CheckOut:'2026-11-25T08:00:00Z'}]);assert.equal(departureButton(c).handlers.click,undefined);assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
});

test('uncertain network or malformed result warns, never repeats write, and requires a fresh journal',()=>{
 for(const kind of ['network','bad','wrong-id','date','sync']){const c=departureClient({checkoutThrows:kind==='sync'});const old=departureButton(c);clickDeparture(c);const pending=c.latest('checkout');if(kind==='network')pending.runner.failure({message:'PRIVATE NETWORK'});if(kind==='bad')pending.runner.success({Id:departureRecord.Id});if(kind==='wrong-id')pending.runner.success({Id:'wrong',CheckOut:'2026-11-25T08:05:00Z'});if(kind==='date')pending.runner.success({Id:departureRecord.Id,CheckOut:new Date()});assert.match(c.elements['checkout-status'].textContent,/Операція могла виконатися/);assert.doesNotMatch(c.elements['checkout-status'].textContent,/PRIVATE/);old.handlers.click();assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);c.latest('journal').runner.failure({message:'offline'});assert.equal(journalCards(c).length,0);c.elements['refresh-journal'].handlers.click();c.latest('journal').runner.success([{...departureRecord}]);clickDeparture(c);assert.equal(c.requests.filter(r=>r.name==='checkout').length,2);}
});

test('changing search while checkout is pending preserves latest query and rejects old read responses',()=>{
 const c=departureClient();clickDeparture(c);const pending=c.latest('checkout');c.input(' bb 9 ');c.tick();const stale=c.latest('search');pending.runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:00:00Z'});const fresh=c.latest('search');assert.notEqual(fresh,stale);assert.equal(fresh.query,'BB9');assert.equal(c.elements['parking-plate'].value,' bb 9 ');stale.runner.success(response([{...departureRecord}]));assert.equal(journalCards(c).length,0);fresh.runner.success(response([]));assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
});

test('checkout completion does not change registration mode or its manually entered draft',()=>{
 const c=departureClient();clickDeparture(c);const pending=c.latest('checkout');c.mode('registration');c.elements['parking-full-name'].value='Manual';c.input('NEW');const reads=c.requests.length;pending.runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:00:00Z'});assert.equal(c.elements['mode-registration'].attributes['aria-pressed'],'true');assert.equal(c.elements['parking-plate'].value,'NEW');assert.equal(c.elements['parking-full-name'].value,'Manual');assert.equal(c.requests.length,reads);c.mode('search');assert.equal(c.latest('search').query,'NEW');
});

test('departed records have no action and detached stale buttons cannot initiate checkout',()=>{
 const c=departureClient();const old=departureButton(c);c.input('NEW');old.handlers.click();assert.equal(c.latest('checkout'),undefined);c.tick();c.latest('search').runner.success(response([{...departureRecord,CheckOut:'2026-11-25T08:00:00Z'}]));assert.equal(departureButton(c).handlers.click,undefined);assert.equal(c.confirmations.length,0);
});


test('completed late parking keeps red delay and third row fixed for every Room category',()=>{
 const c=editClient();const CheckOut='2026-11-25T08:05:00Z';const records=['101','701',''].map((Room,index)=>({...entry,Id:String(index),Room,CheckIn:'2026-11-25T07:00:00Z',StatedDuration:'0:30',CheckOut}));const before=JSON.stringify(records);c.latest('journal').runner.success(records);const cards=journalCards(c);
 for(let i=0;i<cards.length;i++){const card=cards[i];assert.equal(card.children.length,4);const planned=card.children[2].children[1];assert.equal(planned.textContent,'00:35');assert.equal(planned.classList.contains('parking-card-overdue'),true);assert.equal(card.children[3].children[1].children[0].textContent,'25.11 10:05');assert.equal(card.children[1].children[1].textContent,'01:05');}
 assert.equal(cards[0].classList.contains('room-low'),true);assert.equal(cards[1].classList.contains('room-high'),true);assert.equal(cards[2].className,'parking-card');const calls=c.requests.length;for(let i=0;i<3;i++)c.minute();assert.equal(c.requests.length,calls);for(const card of cards){assert.equal(card.children[2].children[1].textContent,'00:35');assert.equal(card.children[2].children[1].classList.contains('parking-card-overdue'),true);assert.equal(card.children[3].children[1].children[0].textContent,'25.11 10:05');assert.equal(card.children[1].children[1].textContent,'01:05');}assert.equal(JSON.stringify(records),before);assertNoClientWrites(c);
});


const statusRow=(id,plate,minute,departed=false)=>{const data=row(id,plate,minute);data[headers.indexOf('CheckOut')]=departed?'2026-11-25T08:00:00Z':'';return data;};
for(const [filter,total] of [['parked',130],['departed',210],['all',340]])test('filter '+filter+' runs before limits 30/100 and counts all matching records',()=>{
 const data=Array.from({length:340},(_,i)=>statusRow(i,'AA',i,i>=130));const s=server(data);
 for(const query of ['', 'a']){const result=s.search(query,filter);assert.equal(result.totalCount,total);assert.equal(result.limit,query?100:30);assert.equal(result.hasMore,true);assert.equal(result.records.length,query?100:30);assert.equal(result.records[0].Id,filter==='parked'?'129':'339');for(const record of result.records)assert.equal(filter==='all'||(filter==='parked'?record.CheckOut==='':record.CheckOut!==''),true);}
});

test('status filtering combines normalized plate substring with CheckOut only, including empty results',()=>{
 const open=statusRow('open','АХ 0000 ХА',1);open[headers.indexOf('StatedDuration')]='0:01';const s=server([open,statusRow('departed','ax0000xa',2,true),statusRow('unrelated','OTHER',3)]);
 for(const query of ['ax 0000 xa','ха','0000']){assert.deepEqual(s.search(query,'parked').records.map(r=>r.Id),['open']);assert.deepEqual(s.search(query,'departed').records.map(r=>r.Id),['departed']);assert.deepEqual(s.search(query,'all').records.map(r=>r.Id),['departed','open']);}
 for(const filter of ['parked','departed','all']){const result=s.search('missing',filter);assert.deepEqual(result.records,[]);assert.equal(result.totalCount,0);assert.equal(result.hasMore,false);assert.equal(server().search('',filter).totalCount,0);}
});

test('status metadata is exact at protective boundaries and legacy unfiltered behavior is preserved',()=>{
 for(const limit of [30,100])for(const count of [0,1,limit,limit+1]){const s=server(Array.from({length:count},(_,i)=>statusRow(i,'AA',i)));const result=s.search(limit===30?'':'AA','parked');assert.equal(result.records.length,Math.min(count,limit));assert.equal(result.totalCount,count);assert.equal(result.hasMore,count>limit);}
 const s=server(Array.from({length:45},(_,i)=>statusRow(i,'AA',i,i%2===0)));assert.equal(s.recent().length,30);assert.deepEqual(s.search('').records,s.recent());assert.equal(s.search('').totalCount,30);assert.equal(s.search('').hasMore,false);assert.equal(s.search('AA').totalCount,45);assert.equal(s.search('','all').totalCount,45);
 for(const filter of [null,'','bad','Parked',{},false,123])assert.throws(()=>server([],{error:true}).search('',filter),/Некоректний фільтр/);
});

test('client defaults to parked and sends explicit status even with empty query',()=>{
 const c=journalClient();assert.equal(c.latest('journal').method,'searchParkings');assert.equal(c.latest('journal').query,'');assert.equal(c.latest('journal').filter,'parked');assert.equal(c.elements['filter-parked'].attributes['aria-pressed'],'true');assert.equal(c.elements['filter-all'].attributes['aria-pressed'],'false');const count=c.requests.length;c.filter('parked');assert.equal(c.requests.length,count);
 for(const value of ['parked','departed','all'])assert.match(html,new RegExp('id="filter-'+value+'"[^>]*type="button"'));
 assert.ok(html.indexOf('class="journal-filters"')>html.indexOf('id="parking-journal"'));assert.ok(html.indexOf('class="journal-filters"')<html.indexOf('id="journal-cards"'));
});

test('filter switching ignores late success/failure and cancels debounce without altering input',()=>{
 const c=journalClient();const initial=c.latest('journal');c.input(' aa 12 ');c.filter('departed');assert.equal(c.latest('search').query,'AA12');assert.equal(c.latest('search').filter,'departed');const departed=c.latest('search');c.tick();assert.equal(c.requests.filter(r=>r.name==='search').length,1);initial.runner.success([entry]);initial.runner.failure({});assert.equal(c.elements['journal-status'].dataset.state,'pending');
 c.filter('all');const all=c.latest('search');departed.runner.success(response([{...entry,CheckOut:'2026-11-25T08:00:00Z'}]));departed.runner.failure({});assert.equal(journalCards(c).length,0);all.runner.success(response([entry]));assert.equal(journalCards(c).length,1);assert.equal(c.elements['parking-plate'].value,' aa 12 ');assert.equal(c.elements['filter-all'].attributes['aria-pressed'],'true');assert.equal(c.elements['filter-departed'].attributes['aria-pressed'],'false');
});

test('empty query validates filtered 30-record metadata, shows totals and rejects incompatible envelopes',()=>{
 const c=journalClient({rawJournalResponse:true});c.latest('journal').runner.success({records:Array.from({length:30},(_,i)=>({...entry,Id:String(i)})),totalCount:70,limit:30,hasMore:true,offset:0,snapshot:'test-snapshot'});assert.equal(journalCards(c).length,30);assert.match(c.elements['journal-status'].textContent,/70.*30/);
 c.filter('departed');c.latest('journal').runner.success({records:[],totalCount:0,limit:30,hasMore:false,offset:0,snapshot:'test-snapshot'});assert.match(c.elements['journal-status'].textContent,/порожній/);
 for(const result of [[],{records:[],totalCount:0,limit:100,hasMore:false},{records:[],totalCount:1,limit:30,hasMore:true}]){const d=journalClient({rawJournalResponse:true});d.latest('journal').runner.success(result);assert.equal(d.elements['journal-status'].dataset.state,'error');}
});

test('registration suggestions remain unchanged and filter survives switching modes',()=>{
 const c=registrationClient();c.mode('search');c.filter('all');c.mode('registration');const before=c.requests.length;c.filter('departed');assert.equal(c.requests.length,before);c.input('АХ 00');c.tick();assert.equal(c.latest('suggestions').query,'AX00');assert.equal(c.latest('suggestions').filter,undefined);assert.equal(c.elements['parking-journal'].hidden,true);c.mode('search');assert.equal(c.latest('search').filter,'all');assert.equal(c.latest('search').query,'AX00');
});

test('checkout refresh preserves status/query and parked results remove a departed record',()=>{
 const c=departureClient();c.input(' aa ');c.tick();c.latest('search').runner.success(response([{...departureRecord}]));clickDeparture(c);c.latest('checkout').runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00Z'});assert.equal(c.latest('search').filter,'parked');assert.equal(c.latest('search').query,'AA');c.latest('search').runner.success(response([]));assert.equal(journalCards(c).length,0);
 c.filter('departed');c.latest('search').runner.success(response([{...departureRecord,CheckOut:'2026-11-25T08:05:00Z'}]));assert.equal(departureButton(c).handlers.click,undefined);assert.equal(c.elements['parking-plate'].value,' aa ');
});

test('changing filter during checkout refreshes only the newest selection after success',()=>{
 const c=departureClient();clickDeparture(c);const pending=c.latest('checkout');c.filter('all');const stale=c.latest('journal');assert.equal(stale.filter,'all');pending.runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00Z'});const fresh=c.latest('journal');assert.notEqual(fresh,stale);assert.equal(fresh.filter,'all');stale.runner.success([{...departureRecord}]);assert.equal(journalCards(c).length,0);fresh.runner.success([{...departureRecord,CheckOut:'2026-11-25T08:05:00Z'}]);assert.equal(journalCards(c).length,1);assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
});

test('editing from departed filter keeps correct Id and retains filter after save and mode changes',()=>{
 const c=editClient();c.filter('departed');const record={...entry,Id:'departed-id',CheckOut:'2026-11-25T08:00:00Z'};c.latest('journal').runner.success([record]);clickEdit(c);assert.equal(c.latest('readEdit').id,record.Id);c.latest('readEdit').runner.success({...editData,Id:record.Id});saveEdit(c);assert.equal(c.latest('update').payload.Id,record.Id);c.latest('update').runner.success({Id:record.Id,Plate:'AA',Updated:true});assert.equal(c.latest('journal').filter,'departed');c.mode('search');assert.equal(c.latest('journal').filter,'departed');assert.equal(c.elements['filter-departed'].attributes['aria-pressed'],'true');
});

// TASK-011.2: exceptions in client callbacks must never retain checkoutPending.
for(const fault of ['departure-dom','planned-dom','readonly-dto'])test('checkout releases pending after acknowledged success and '+fault+' failure',()=>{
 const c=departureClient();const card=journalCards(c)[0];
 // These errors intentionally contain private-looking data: diagnostics must not log them.
 if(fault==='departure-dom')card.children[3].children[1].replaceChildren=()=>{throw Error('PRIVATE PLATE PHONE ID');};
 if(fault==='planned-dom')card.children[2].children[1].classList.toggle=()=>{throw Error('PRIVATE PLATE PHONE ID');};
 if(fault==='readonly-dto'){
  c.input('TEST');c.tick();const frozen=Object.freeze({...departureRecord});c.latest('search').runner.success(response([frozen]));
 }
 clickDeparture(c);const pending=c.latest('checkout');
 assert.doesNotThrow(()=>pending.runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00Z'}));
 const status=c.elements['checkout-status'];assert.equal(status.dataset.state,'error');
 assert.match(status.textContent,/Вибуття оформлено, але журнал не вдалося оновити/);
 assert.match(status.textContent,/Оновити журнал/);assert.doesNotMatch(status.textContent,/могла виконатися/);
 const events=c.diagnosticLogs.filter(log=>String(log[0]).startsWith('[checkout:'));
 assert.deepEqual(events.map(log=>log[0]),['[checkout:start]','[checkout:response]','[checkout:dto]','[checkout:card-error]','[checkout:finish]']);
 assert.equal(events[2][1].valid,true);assert.equal(events[4][1].confirmed,true);
 assert.doesNotMatch(JSON.stringify(events),/PRIVATE|AA0000|Employee|"id"/);
 assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
 // A duplicate callback cannot write, refresh, or overwrite the confirmed message.
 const reads=c.requests.length;pending.runner.failure({});pending.runner.success({});assert.equal(c.requests.length,reads);
 const fresh=c.latest(fault==='readonly-dto'?'search':'journal');const other={...departureRecord,Id:'other'};
 fresh.runner.success(fault==='readonly-dto'?response([other]):[other]);
 assert.equal(departureButton(c).disabled,false);clickDeparture(c);assert.equal(c.latest('checkout').id,'other');
});

for(const value of [undefined,null,{Id:'id',CheckOut:'not-a-date'}])test('unverifiable checkout response releases pending with uncertainty warning: '+JSON.stringify(value),()=>{
 const c=departureClient();clickDeparture(c);c.latest('checkout').runner.success(value);
 assert.equal(c.elements['checkout-status'].dataset.state,'error');assert.match(c.elements['checkout-status'].textContent,/Операція могла виконатися/);
 const logs=c.diagnosticLogs.filter(log=>String(log[0]).startsWith('[checkout:'));
 assert.equal(logs.find(log=>log[0]==='[checkout:dto]')[1].valid,false);
 assert.equal(logs.filter(log=>log[0]==='[checkout:finish]').length,1);
 assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
 c.latest('journal').runner.success([{...departureRecord,Id:'other'}]);assert.equal(departureButton(c).disabled,false);
});

test('checkout handles synchronous journal refresh exception after confirmed success',()=>{
 const c=departureClient();clickDeparture(c);const cards=c.elements['journal-cards'];const replace=cards.replaceChildren;
 cards.replaceChildren=()=>{throw Error('PRIVATE JOURNAL');};
 assert.doesNotThrow(()=>c.latest('checkout').runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00Z'}));
 assert.match(c.elements['checkout-status'].textContent,/Вибуття оформлено, але журнал не вдалося оновити/);
 assert.equal(c.elements['refresh-journal'].disabled,false);
 assert.equal(cards.attributes['aria-busy'],'false');assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
 cards.replaceChildren=replace;c.elements['refresh-journal'].handlers.click();c.latest('journal').runner.success([{...departureRecord,Id:'other'}]);clickDeparture(c);assert.equal(c.latest('checkout').id,'other');
});

test('checkout failure and network uncertainty both release pending without logging error data',()=>{
 for(const error of [{message:'Error: Вибуття оформлено раніше.'},{message:'PRIVATE NETWORK ID PHONE'}]){
  const c=departureClient();clickDeparture(c);c.latest('checkout').runner.failure(error);
  assert.equal(c.elements['checkout-status'].dataset.state,'error');
  assert.equal(c.diagnosticLogs.filter(log=>log[0]==='[checkout:finish]').length,1);
  assert.doesNotMatch(JSON.stringify(c.diagnosticLogs.filter(log=>String(log[0]).startsWith('[checkout:'))),/PRIVATE/);
  assert.equal(c.requests.filter(r=>r.name==='checkout').length,1);
  c.latest('journal').runner.success([{...departureRecord,Id:'other'}]);clickDeparture(c);assert.equal(c.latest('checkout').id,'other');
 }
});

// TASK-012B.1: compact directory selectors keep explicit visual and accessible states.
test('directory selects start pending and become green placeholders with unchanged numeric options',()=>{
 const c=journalClient();c.mode('registration');
 for(const id of ['employee-select','parking-spot-select']){const el=c.elements[id];assert.equal(el.dataset.state,'pending');assert.equal(el.dataset.empty,'true');}
 assert.equal(c.elements['parking-operation-heading'].hidden,true);
 c.loadEmployees();c.latest('spots').runner.success([{Id:140,Name:'Spot 140'}]);
 for(const [id,label,value] of [['employee-select','Працівник','1'],['parking-spot-select','Паркомісце','140']]){
  const el=c.elements[id];assert.equal(el.dataset.state,'success');assert.equal(el.dataset.empty,'true');assert.equal(el.children[0].text,label);assert.equal(el.children[0].value,'');assert.equal(el.children[1].value,value);assert.equal(el.disabled,false);
  el.value=value;el.handlers.change();assert.equal(el.dataset.empty,'false');el.value='';el.handlers.change();assert.equal(el.dataset.empty,'true');
 }
 assertNoClientWrites(c);
});

test('directory RPC and malformed responses show red in-field errors without exposing infrastructure details',()=>{
 for(const malformed of [false,true]){
  const c=journalClient();c.mode('registration');
  for(const name of ['employees','spots']){const req=c.latest(name);if(malformed)req.runner.success([{}]);else req.runner.failure({message:'PRIVATE SERVER'});}
  for(const id of ['employee-select','parking-spot-select']){const el=c.elements[id];assert.equal(el.dataset.state,'error');assert.equal(el.children[0].text,'Помилка');assert.equal(el.children[0].value,'');assert.equal(el.disabled,true);assert.equal(el.attributes['aria-busy'],'false');}
  assert.equal(c.elements['register-parking'].disabled,true);assertNoClientWrites(c);
 }
});

test('empty directories preserve existing disabled selection behavior',()=>{
 const c=journalClient();c.latest('employees').runner.success([]);c.latest('spots').runner.success([]);
 assert.equal(c.elements['employee-select'].children[0].text,'Немає працівників');assert.equal(c.elements['parking-spot-select'].children[0].text,'Паркомісце');
 for(const id of ['employee-select','parking-spot-select']){assert.equal(c.elements[id].disabled,true);assert.equal(c.elements[id].dataset.empty,'true');assert.equal(c.elements[id].dataset.state,'success');}
});

test('programmatic spot fill and clearing restore selected and placeholder appearances',()=>{
 const c=selectableSuggestionClient();chooseHint(c);c.latest('prefill').runner.success(detail);
 assert.equal(c.elements['parking-spot-select'].value,'2');assert.equal(c.elements['parking-spot-select'].dataset.empty,'false');
 c.submit();c.latest('parking').runner.success({Id:'new',Plate:'AA0000',CheckIn:'2026-11-25T08:00:00Z'});
 assert.equal(c.elements['parking-spot-select'].value,'');assert.equal(c.elements['parking-spot-select'].dataset.empty,'true');assert.equal(c.elements['employee-select'].value,'1');assert.equal(c.elements['employee-select'].dataset.empty,'false');
 const e=editClient();clickEdit(e);e.latest('readEdit').runner.success(editData);assert.equal(e.elements['parking-operation-heading'].hidden,false);assert.equal(e.elements['parking-spot-select'].dataset.empty,'false');e.elements['cancel-parking-edit'].handlers.click();assert.equal(e.elements['parking-operation-heading'].hidden,true);assert.equal(e.elements['parking-spot-select'].dataset.empty,'true');
});

test('compact form markup provides full-width plate, accessible two-column selects and hidden status announcements',()=>{
 const source=fs.readFileSync(path.join(root,'src/client/html/Index.html'),'utf8');
 assert.ok(source.indexOf('id="parking-plate"')<source.indexOf('class="registration-directories"'));
 assert.match(source,/grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
 assert.match(source,/name="viewport" content="width=device-width, initial-scale=1"/);
 for(const [id,label,loading] of [['employee-select','Працівник','Працівник…'],['parking-spot-select','Паркомісце','Паркомісце…']]){
  const tag=source.match(new RegExp('<select\\s+id="'+id+'"[\\s\\S]*?<\\/select>'))[0];assert.ok(tag.includes('aria-label="'+label+'"'));assert.ok(tag.includes('>'+loading+'</option>'));assert.ok(!source.includes('<label for="'+id+'">'));
 }
 for(const id of ['employee-status','parking-spot-status'])assert.match(source,new RegExp('id="'+id+'"\\s+class="visually-hidden"'));
 assert.match(source,/#parking-form \.registration-directories select\[data-state='success'\]\[data-empty='true'\] \{ color: #146334; \}/);
 assert.match(source,/select\[data-state='error'\] \{ color: #a82020; opacity: 1; \}/);
});

test('app version is injected from package.json and is visible beside the unchanged application name',()=>{
 const version=require('../package.json').version;assert.ok(html.includes('<h1>Паркінг ERP <span class="app-version">v'+version+'</span></h1>'));assert.ok(!html.includes('<!-- APP_VERSION -->'));assert.match(html,/\.app-version \{[^}]*color: #647480/);
});

function datedRow(id,iso,departed=false,plate='AA0000'){const r=row(id,plate);r[2]=iso;r[3]=departed?'2026-11-27T10:00:00Z':'';return r;}
for(const [date,start,end] of [
 ['2026-11-26','2026-11-25T22:00:00.000Z','2026-11-26T22:00:00.000Z'],
 ['2026-06-01','2026-05-31T21:00:00.000Z','2026-06-01T21:00:00.000Z'],
 ['2026-03-29','2026-03-28T22:00:00.000Z','2026-03-29T21:00:00.000Z'],
 ['2026-10-25','2026-10-24T21:00:00.000Z','2026-10-25T22:00:00.000Z']
])test('arrival date uses Ukrainian calendar boundaries including DST: '+date,()=>{
 const s=server([datedRow('before',new Date(Date.parse(start)-1).toISOString()),datedRow('start',start),datedRow('last',new Date(Date.parse(end)-1).toISOString()),datedRow('after',end)]);
 const r=s.search('','all',date);assert.deepEqual(r.records.map(x=>x.Id),['last','start']);assert.equal(r.totalCount,2);assert.equal(r.hasMore,false);
});

test('date combines with every status and plate query before counts, sorting and 30/100 caps',()=>{
 const rows=Array.from({length:125},(_,i)=>datedRow('match'+i,new Date(Date.parse('2026-11-26T08:00:00Z')+i*60000).toISOString(),i<50));
 rows.push(...Array.from({length:40},(_,i)=>datedRow('wrong-day'+i,'2026-11-27T10:00:00Z')),datedRow('wrong-plate','2026-11-26T20:00:00Z',false,'OTHER'));
 const s=server(rows);for(const [filter,count]of [['parked',75],['departed',50],['all',125]]){
  const search=s.search('aa',filter,'2026-11-26');assert.equal(search.totalCount,count);assert.equal(search.records.length,Math.min(count,100));assert.equal(search.hasMore,count>100);assert.equal(search.limit,100);
  const recent=s.search('',filter,'2026-11-26');const total=count+(filter==='departed'?0:1);assert.equal(recent.totalCount,total);assert.equal(recent.records.length,30);assert.equal(recent.hasMore,true);assert.equal(recent.limit,30);
 }
 assert.equal(s.search('missing','all','2026-11-26').totalCount,0);assert.equal(s.search('aa','all','2026-11-28').totalCount,0);
 assert.equal(s.search('','all','2026-11-26').records[0].Id,'wrong-plate');
});

test('date is optional for legacy calls, empty means no date, invalid dates fail before reading',()=>{
 const s=server([datedRow('one','2026-11-26T10:00:00Z'),datedRow('two','2026-11-27T10:00:00Z',true)]);
 assert.deepEqual(s.search('').records,s.recent());assert.deepEqual(s.search('','all',''),s.search('','all'));assert.equal(s.search('aa').totalCount,2);
 for(const value of [0,{},'2026-1-01','26.11.2026','2026-02-30','2025-02-29','2026-13-01','2026-11-26T00:00:00Z'])assert.throws(()=>s.search('','all',value),/Некоректна дата прибуття/);
 assert.equal(s.search('','all','2024-02-29').records.length,0);
});

function setJournalDate(c,value){c.elements['journal-checkin-date'].value=value;c.elements['journal-checkin-date'].handlers.change();}
test('date changes reload, retain query/status, ignore stale success and failure and support explicit clear',()=>{
 const c=journalClient();c.filter('all');c.input(' aa ');c.tick();const old=c.latest('search');setJournalDate(c,'2026-11-25');const first=c.latest('search');setJournalDate(c,'2026-11-26');const latest=c.latest('search');
 assert.equal(latest.checkInDate,'2026-11-26');assert.equal(latest.query,'AA');assert.equal(latest.filter,'all');assert.equal(c.elements['clear-journal-date'].hidden,false);
 old.runner.success(response([entry]));first.runner.success(response([entry]));first.runner.failure({});assert.equal(journalCards(c).length,0);
 latest.runner.success(response([entry]));assert.equal(journalCards(c).length,1);
 c.elements['refresh-journal'].handlers.click();assert.equal(c.latest('search').checkInDate,'2026-11-26');c.latest('search').runner.success(response([entry]));
 c.elements['clear-journal-date'].handlers.click();assert.equal(c.latest('search').checkInDate,'');assert.equal(c.elements['journal-checkin-date'].value,'');assert.equal(c.elements['clear-journal-date'].hidden,true);assert.equal(c.elements['parking-plate'].value,' aa ');
});

test('date remains selected after checkout and registration mode round trip',()=>{
 const c=departureClient();c.filter('all');c.input('aa');c.tick();setJournalDate(c,'2026-11-25');c.latest('search').runner.success(response([{...departureRecord}]));clickDeparture(c);c.latest('checkout').runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00Z'});assert.equal(c.latest('search').checkInDate,'2026-11-25');assert.equal(c.latest('search').query,'AA');assert.equal(c.latest('search').filter,'all');
 c.mode('registration');assert.equal(c.elements['journal-checkin-date'].value,'2026-11-25');assert.equal(c.latest('suggestions').query,'AA');c.mode('search');assert.equal(c.latest('search').checkInDate,'2026-11-25');
});

test('date survives edit save and is not included in update payload',()=>{
 const c=editClient();setJournalDate(c,'2026-11-24');c.latest('journal').runner.success([entry]);clickEdit(c);c.latest('readEdit').runner.success(editData);c.elements['save-parking-edit'].handlers.click();assert.equal('checkInDate' in c.latest('update').payload,false);c.latest('update').runner.success({Id:entry.Id,Plate:entry.Plate,Updated:true});assert.equal(c.elements['journal-checkin-date'].value,'2026-11-24');assert.equal(c.latest('journal').checkInDate,'2026-11-24');
});


test('empty arrival date survives serialized RPC on initial load, clear and repeated date selection',()=>{
 const c=journalClient();const s=server([datedRow('nov25','2026-11-25T10:00:00Z'),datedRow('nov26','2026-11-26T10:00:00Z')]);
 function deliver(expectedDate,expectedIds){
  const req=c.latest('journal');assert.equal(req.checkInDate,expectedDate);
  const args=JSON.parse(JSON.stringify([req.query,req.filter,req.checkInDate]));
  const result=s.ctx.searchParkings(...args);assert.deepEqual(Array.from(result.records,r=>r.Id),expectedIds);
  req.runner.success(result);assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(journalCards(c).length,expectedIds.length);
 }
 deliver('',['nov26','nov25']);setJournalDate(c,'2026-11-25');deliver('2026-11-25',['nov25']);
 c.elements['clear-journal-date'].handlers.click();deliver('',['nov26','nov25']);
 setJournalDate(c,'2026-11-26');deliver('2026-11-26',['nov26']);
 assert.equal(c.requests.filter(r=>r.name==='checkout'||r.name==='parking'||r.name==='update').length,0);
});

test('GAS boundary normalizes absent, undefined, empty and transport-null dates while rejecting invalid dates',()=>{
 const s=server([datedRow('one','2026-11-26T10:00:00Z'),datedRow('two','2026-11-27T10:00:00Z',true)]);
 const legacy=JSON.stringify(s.ctx.searchParkings(''));
 assert.equal(JSON.stringify(s.ctx.searchParkings('',undefined)),legacy);
 for(const date of [undefined,'',null]){
  const args=JSON.parse(JSON.stringify(['','all',date]));
  assert.deepEqual(Array.from(s.ctx.searchParkings(...args).records,r=>r.Id),['two','one']);
 }
 assert.equal(JSON.stringify(s.ctx.searchParkings('','all',undefined)),JSON.stringify(s.ctx.searchParkings('','all','')));
 for(const date of ['invalid',' ','2026-02-30',false,0,{}])assert.throws(()=>s.ctx.searchParkings('','all',date),/Некоректна дата прибуття/);
 assert.deepEqual(Array.from(s.ctx.searchParkings('aa','parked','2026-11-26').records,r=>r.Id),['one']);
});

function tippedRow(id,iso,tips,departed=false,plate='AA0000'){const r=datedRow(id,iso,departed,plate);r[headers.indexOf('Tips')]=tips;return r;}
test('daily tips include all arrivals independent of status, plate and the 30/100 result caps, with one sheet read',()=>{
 const rows=[...Array.from({length:125},(_,i)=>tippedRow('match'+i,'2026-11-26T10:00:00Z',1,i%2===0)),...Array.from({length:40},(_,i)=>tippedRow('other'+i,'2026-11-26T11:00:00Z',2,i%2===0,'OTHER')),tippedRow('wrong-day','2026-11-27T10:00:00Z',999)];
 for(const filter of ['parked','departed','all'])for(const query of ['','aa','missing']){
  const s=server(rows);const r=s.search(query,filter,'2026-11-26');assert.equal(r.tipsTotal,'205');assert.equal(s.reads(),1);assert.ok(r.records.length<165);if(query==='missing')assert.equal(r.records.length,0);
 }
 assert.equal(server(rows).search('aa','all','2026-11-27').tipsTotal,'999');assert.equal(server(rows).search('','all').tipsTotal,undefined);
});

for(const [amounts,expected] of [[[],'0'],[[null,'',0],'0'],[[0.1,0.2],'0.3'],[[12.5,30,0.01],'42.51'],[[0.001,0.0001],'0.0011'],[[1e-7,2e-7],'0.0000003'],[[9007199254740991,0.01],'9007199254740991.01'],[[1e21,0.5],'1000000000000000000000.5']])test('tips decimal sum does not round or acquire binary addition noise: '+expected,()=>{
 const rows=amounts.map((value,i)=>tippedRow('id'+i,'2026-11-26T10:00:00Z',value));const r=server(rows).search('','all','2026-11-26');assert.equal(r.tipsTotal,expected);assert.equal(JSON.parse(JSON.stringify(r)).tipsTotal,expected);
});

test('tips summary follows date/all status, rejects stale totals and refreshes without changing search',()=>{
 const c=journalClient();const total=c.elements['journal-tips-total'];assert.equal(total.hidden,true);setJournalDate(c,'2026-11-26');assert.equal(total.hidden,true);c.latest('journal').runner.success([]);assert.equal(total.hidden,true);
 c.filter('all');const first=c.latest('journal');first.runner.success({records:[],totalCount:0,limit:30,hasMore:false,tipsTotal:'12.5'});assert.equal(total.hidden,false);assert.equal(total.textContent,'Чайові: 12,5 грн');
 c.input('missing');assert.equal(total.hidden,true);c.tick();c.latest('search').runner.success({...response([]),tipsTotal:'12.5'});assert.equal(total.textContent,'Чайові: 12,5 грн');
 setJournalDate(c,'2026-11-27');const old=c.latest('search');assert.equal(total.hidden,true);setJournalDate(c,'2026-11-28');const latest=c.latest('search');old.runner.success({...response([]),tipsTotal:'999'});old.runner.failure({});assert.equal(total.hidden,true);latest.runner.success({...response([]),tipsTotal:'0'});assert.equal(total.textContent,'Чайові: 0 грн');
 c.filter('departed');assert.equal(total.hidden,true);c.latest('search').runner.success({...response([]),tipsTotal:'999'});assert.equal(total.hidden,true);c.filter('all');c.latest('search').runner.success({...response([]),tipsTotal:'5'});assert.equal(total.textContent,'Чайові: 5 грн');
 c.elements['refresh-journal'].handlers.click();assert.equal(total.hidden,true);assert.equal(c.latest('search').checkInDate,'2026-11-28');c.latest('search').runner.success({...response([]),tipsTotal:'6'});assert.equal(total.textContent,'Чайові: 6 грн');
 c.elements['clear-journal-date'].handlers.click();assert.equal(total.hidden,true);assert.equal(c.elements['parking-plate'].value,'missing');c.latest('search').runner.success(response([]));assert.equal(total.hidden,true);
});

test('missing or invalid total never displays a fabricated zero; journal RPC errors hide prior summary',()=>{
 for(const value of [undefined,null,0,'NaN','-1','<script>']){const c=journalClient();c.filter('all');setJournalDate(c,'2026-11-26');c.latest('journal').runner.success({records:[],totalCount:0,limit:30,hasMore:false,tipsTotal:value});assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(c.elements['journal-tips-total'].dataset.state,'error');assert.match(c.elements['journal-tips-total'].textContent,/Не вдалося/);c.elements['refresh-journal'].handlers.click();c.latest('journal').runner.failure({});assert.equal(c.elements['journal-tips-total'].hidden,true);}
});

const occupancyData=[{Id:2,Name:'Second',Plates:['AA','BB'],Conflict:true},{Id:0,Name:'Zero',Plates:[],Conflict:false},{Id:1,Name:'First',Plates:['CC'],Conflict:false}];
const toggleSpots=(c,view)=>c.elements['spots-'+view].handlers.click();
test('occupancy starts completely closed, only opens after a click, and same-half click closes without another RPC',()=>{
 const c=journalClient();assert.equal(c.latest('occupancy'),undefined);assert.equal(c.elements['spot-occupancy-panel'].hidden,true);for(const id of ['spots-occupied','spots-free'])assert.equal(c.elements[id].attributes['aria-pressed'],'false');
 toggleSpots(c,'occupied');assert.equal(c.elements['spot-occupancy-panel'].hidden,false);assert.equal(c.elements['spot-occupancy-status'].dataset.state,'pending');c.latest('occupancy').runner.success(occupancyData);const items=c.elements['spot-occupancy-list'].children;assert.equal(items.length,2);assert.match(items[0].textContent,/Second — AA, BB.*Конфлікт/);assert.equal(items[0].className,'spot-conflict');assert.equal(items[1].textContent,'First — CC');
 const calls=c.requests.length;toggleSpots(c,'occupied');assert.equal(c.requests.length,calls);assert.equal(c.elements['spot-occupancy-panel'].hidden,true);assert.equal(c.elements['spot-occupancy-status'].textContent,'');assert.equal(c.elements['spot-occupancy-list'].children.length,0);for(const id of ['spots-occupied','spots-free'])assert.equal(c.elements[id].attributes['aria-pressed'],'false');assertNoClientWrites(c);
});
test('switching halves replaces list, ignores stale callbacks, and reopening fetches updated occupancy',()=>{
 const c=journalClient();toggleSpots(c,'occupied');const old=c.latest('occupancy');toggleSpots(c,'free');const fresh=c.latest('occupancy');old.runner.success(occupancyData);old.runner.failure({});assert.equal(c.elements['spot-occupancy-status'].dataset.state,'pending');fresh.runner.success(occupancyData);assert.equal(c.elements['spot-occupancy-list'].children[0].textContent,'Zero');assert.equal(c.elements['spot-occupancy-list'].children.length,1);
 toggleSpots(c,'free');toggleSpots(c,'free');assert.notEqual(c.latest('occupancy'),fresh);c.latest('occupancy').runner.success(occupancyData.map(s=>({...s,Plates:[],Conflict:false})));assert.equal(c.elements['spot-occupancy-list'].children.length,3);assert.equal(c.requests.filter(r=>r.name==='occupancy').length,3);
});
test('closing during loading invalidates both success and failure without hidden residual content',()=>{
 const c=journalClient();toggleSpots(c,'occupied');const pending=c.latest('occupancy');toggleSpots(c,'occupied');pending.runner.success(occupancyData);pending.runner.failure({});assert.equal(c.elements['spot-occupancy-panel'].hidden,true);assert.equal(c.elements['spot-occupancy-status'].textContent,'');assert.equal(c.elements['spot-occupancy-list'].children.length,0);
});
test('occupancy remains independent of journal query, date, status and limits and never initiates writes',()=>{
 const c=journalClient();c.filter('departed');c.input('  query ');c.tick();setJournalDate(c,'2026-11-27');const journal=c.latest('search');const reads=c.requests.filter(r=>r.name==='search'||r.name==='journal').length;
 toggleSpots(c,'occupied');assert.equal(c.latest('search'),journal);c.latest('occupancy').runner.success(occupancyData);assert.equal(c.elements['parking-plate'].value,'  query ');assert.equal(c.elements['journal-checkin-date'].value,'2026-11-27');assert.equal(c.elements['filter-departed'].attributes['aria-pressed'],'true');assert.equal(c.requests.filter(r=>r.name==='search'||r.name==='journal').length,reads);c.filter('all');assert.equal(c.elements['spot-occupancy-list'].children.length,2);assert.equal(c.requests.filter(r=>r.name==='occupancy').length,1);assertNoClientWrites(c);
});
test('empty occupancy lists and invalid/error responses have concise messages and can be reopened',()=>{
 for(const view of ['occupied','free']){const c=journalClient();toggleSpots(c,view);c.latest('occupancy').runner.success([]);assert.match(c.elements['spot-occupancy-status'].textContent,/немає/);assert.equal(c.elements['spot-occupancy-status'].dataset.state,'success');}
 for(const bad of [null,{},[{Id:1,Name:'A',Plates:[],Conflict:true}]]){const c=journalClient();toggleSpots(c,'occupied');c.latest('occupancy').runner.success(bad);assert.equal(c.elements['spot-occupancy-status'].dataset.state,'error');toggleSpots(c,'occupied');toggleSpots(c,'occupied');c.latest('occupancy').runner.failure({message:'PRIVATE'});assert.doesNotMatch(c.elements['spot-occupancy-status'].textContent,/PRIVATE/);assert.equal(c.elements['spot-occupancy-status'].dataset.state,'error');}
});
test('switching to registration or edit closes occupancy and preserves a single plate input and its value',()=>{
 const c=editClient();assert.ok(c.elements['journal-plate-slot'].children.includes(c.elements['plate-controls']));c.elements['parking-plate'].value='Manual';toggleSpots(c,'occupied');const pending=c.latest('occupancy');c.mode('registration');assert.equal(c.elements['spot-occupancy-panel'].hidden,true);assert.ok(c.elements['registration-plate-slot'].children.includes(c.elements['plate-controls']));assert.equal(c.elements['parking-plate'].value,'Manual');pending.runner.success(occupancyData);assert.equal(c.elements['spot-occupancy-list'].children.length,0);c.mode('search');assert.equal(c.elements['spot-occupancy-panel'].hidden,true);
 const e=editClient();toggleSpots(e,'occupied');e.latest('occupancy').runner.success(occupancyData);clickEdit(e);e.latest('readEdit').runner.success(editData);assert.equal(e.elements['spot-occupancy-panel'].hidden,true);assert.equal(e.elements['parking-plate'].value,editData.Plate);assertNoClientWrites(e);
});

const replacementUuid='10000000-0000-4000-8000-000000000001';
function replacementClient(){const c=journalClient({manualSpotState:true,rawSpotResult:true});c.loadEmployees();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);c.mode('registration');c.elements['employee-select'].value='1';c.elements['parking-spot-select'].value='2';c.elements['parking-notes'].value='Manual';c.input('NEW');return c;}
function replySpot(c,active=[{Id:'old',Plate:'OLD'}]){c.latest('spotState').runner.success({SpotId:2,Name:'Second',Active:active,RegistrationId:replacementUuid});}
function confirmReplacement(c){c.elements['confirm-spot-replacement'].handlers.click();}
const protectedResult={Id:replacementUuid,Plate:'NEW',CheckIn:'2026-11-28T09:10:11.123Z',Closed:[{Id:'old',CheckOut:'2026-11-28T09:10:11.123Z'}],ReplacedId:'old',ReplacedCheckOut:'2026-11-28T09:10:11.123Z'};
test('spot selection alone never checks or writes; submitting an occupied spot requires explicit confirm or cancel',()=>{
 const c=replacementClient();assert.equal(c.latest('spotState'),undefined);assert.equal(c.latest('parking'),undefined);c.submit();replySpot(c);assert.equal(c.elements['spot-replacement-confirmation'].hidden,false);assert.match(c.elements['spot-replacement-message'].textContent,/Second.*OLD/);assert.equal(c.latest('parking'),undefined);assert.equal(c.latest('checkout'),undefined);c.elements['cancel-spot-replacement'].handlers.click();assert.equal(c.elements['spot-replacement-confirmation'].hidden,true);assert.equal(c.elements['parking-plate'].value,'NEW');assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.latest('parking'),undefined);confirmReplacement(c);assert.equal(c.latest('parking'),undefined);
});
test('free spot registers through the same guarded operation without showing confirmation',()=>{
 const c=replacementClient();c.submit();replySpot(c,[]);assert.equal(c.elements['spot-replacement-confirmation'].hidden,true);assert.equal(c.latest('parking').method,'registerParkingOnSpot');assert.deepEqual(Array.from(c.latest('parking').previousId),[]);c.latest('parking').runner.success({...protectedResult,Closed:[],ReplacedId:'',ReplacedCheckOut:''});assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.elements['employee-select'].value,'1');
});
test('confirmation sends one combined operation with expected old Id and token, preserves filters, and refreshes journal/occupancy',()=>{
 const c=replacementClient();c.elements['journal-checkin-date'].value='2026-11-28';c.elements['parking-tips'].value='0';c.submit();replySpot(c);confirmReplacement(c);confirmReplacement(c);c.submit();const req=c.latest('parking');assert.deepEqual(Array.from(req.previousId),['old']);assert.equal(req.registrationId,replacementUuid);assert.equal(req.payload.SpotId,2);assert.equal(req.payload.Tips,0);assert.equal(c.requests.filter(r=>r.name==='parking').length,1);assert.equal(c.latest('checkout'),undefined);assert.equal(c.elements['mode-search'].disabled,true);req.runner.success(protectedResult);assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.elements['parking-spot-select'].value,'');assert.equal(c.elements['parking-notes'].value,'');assert.equal(c.elements['employee-select'].value,'1');assert.equal(c.latest('journal').checkInDate,'2026-11-28');assert.equal(c.latest('journal').filter,'parked');assert.equal(c.elements['spot-occupancy-panel'].hidden,true);const reads=c.requests.length;req.runner.success(protectedResult);req.runner.failure({});assert.equal(c.requests.length,reads);c.mode('search');toggleSpots(c,'occupied');assert.ok(c.latest('occupancy'));
});
test('multiple active cars and preflight errors preserve the draft and never start replacement',()=>{
 for(const kind of ['multiple','rpc','bad']){const c=replacementClient();c.submit();if(kind==='multiple')c.latest('spotState').runner.failure({message:'[SPOT_CONFLICT] Кілька активних записів'});else if(kind==='rpc')c.latest('spotState').runner.failure({message:'PRIVATE'});else c.latest('spotState').runner.success({});assert.equal(c.latest('parking'),undefined);assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.elements['spot-replacement-confirmation'].hidden,true);assert.doesNotMatch(c.elements['parking-status'].textContent,/PRIVATE/);}
});
test('changed-occupancy conflict returns to editable draft and requires a new explicit confirmation',()=>{
 const c=replacementClient();c.submit();replySpot(c);confirmReplacement(c);c.latest('parking').runner.failure({message:'[SPOT_CONFLICT] Стан паркомісця змінився. Оновіть дані.'});assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.elements['check-spot-registration'].hidden,true);assert.equal(c.requests.filter(r=>r.name==='parking').length,1);c.submit();replySpot(c,[{Id:'other',Plate:'OTHER'}]);assert.match(c.elements['spot-replacement-message'].textContent,/OTHER/);assert.equal(c.requests.filter(r=>r.name==='parking').length,1);confirmReplacement(c);assert.deepEqual(Array.from(c.latest('parking').previousId),['other']);
});
for(const kind of ['rpc','invalid','rolled-back'])test('uncertain result blocks another write and verifies outcome read-only: '+kind,()=>{
 const c=replacementClient();c.submit();replySpot(c);confirmReplacement(c);const req=c.latest('parking');if(kind==='invalid')req.runner.success({Id:'wrong'});else req.runner.failure({message:kind==='rolled-back'?'[SPOT_ROLLED_BACK] Відновлено попереднє паркування. Перевірте результат.':'PRIVATE NETWORK'});assert.equal(c.elements['register-parking'].disabled,true);assert.equal(c.elements['check-spot-registration'].hidden,false);assert.equal(c.elements['parking-notes'].value,'Manual');c.submit();assert.equal(c.requests.filter(r=>r.name==='parking').length,1);c.elements['check-spot-registration'].handlers.click();c.elements['check-spot-registration'].handlers.click();assert.equal(c.requests.filter(r=>r.name==='spotStatus').length,1);c.latest('spotStatus').runner.success({NewFound:true,NewId:replacementUuid,NewPlate:'NEW',NewCheckIn:protectedResult.CheckIn,Previous:[{Id:'old',Found:true,CheckOut:protectedResult.ReplacedCheckOut}],PreviousFound:true,PreviousCheckOut:protectedResult.ReplacedCheckOut});assert.equal(c.requests.filter(r=>r.name==='parking').length,1);assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.elements['parking-status'].dataset.state,'success');
});
test('verification of missing or partial new record never retries automatically or clears an unregistered draft',()=>{
 for(const newFound of [false,true]){const c=replacementClient();c.submit();replySpot(c);confirmReplacement(c);c.latest('parking').runner.failure({});c.elements['check-spot-registration'].handlers.click();c.latest('spotStatus').runner.success({NewFound:newFound,NewId:newFound?replacementUuid:'',NewPlate:newFound?'NEW':'',NewCheckIn:newFound?protectedResult.CheckIn:'',Previous:[{Id:'old',Found:true,CheckOut:''}],PreviousFound:true,PreviousCheckOut:''});assert.equal(c.elements['parking-notes'].value,'Manual');assert.equal(c.requests.filter(r=>r.name==='parking').length,1);assert.equal(c.elements['register-parking'].disabled,newFound);assert.equal(c.elements['parking-status'].dataset.state,'error');}
});


test('late preflight callbacks after cancellation cannot reopen confirmation or start another operation',()=>{
 const c=replacementClient();c.submit();const preflight=c.latest('spotState');replySpot(c);c.elements['cancel-spot-replacement'].handlers.click();replySpot(c);preflight.runner.failure({});assert.equal(c.elements['spot-replacement-confirmation'].hidden,true);assert.equal(c.latest('parking'),undefined);assert.equal(c.elements['parking-plate'].value,'NEW');
});
test('protected validation errors keep the draft editable and do not imply an uncertain write',()=>{
 const c=replacementClient();c.submit();replySpot(c);confirmReplacement(c);c.latest('parking').runner.failure({message:'[SPOT_VALIDATION] Введіть не більше трьох слів.'});assert.equal(c.elements['register-parking'].disabled,false);assert.equal(c.elements['check-spot-registration'].hidden,true);assert.match(c.elements['parking-status'].textContent,/трьох слів/);assert.equal(c.elements['parking-notes'].value,'Manual');
});

test('combined car and spot conflicts list both records, require one confirmation, and send exact Ids',()=>{
 const c=replacementClient();c.submit();replySpot(c,[{Id:'car',Plate:'NEW',SpotName:'Tenth'},{Id:'old',Plate:'OLD',SpotName:'Second'}]);assert.match(c.elements['spot-replacement-message'].textContent,/Tenth.*NEW.*Second.*OLD/);assert.equal(c.latest('parking'),undefined);confirmReplacement(c);const req=c.latest('parking');assert.deepEqual(Array.from(req.previousId),['car','old']);assert.equal(c.requests.filter(r=>r.name==='parking').length,1);
 req.runner.success({...protectedResult,Closed:[{Id:'car',CheckOut:protectedResult.CheckIn},{Id:'old',CheckOut:protectedResult.CheckIn}]});assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.elements['employee-select'].value,'1');assert.ok(c.latest('journal'));
});
test('no selected spot still checks normalized vehicle conflicts and cancellation never writes',()=>{
 const c=replacementClient();c.elements['parking-spot-select'].value='';c.input('ax 0000 xa');c.submit();assert.equal(c.latest('spotState').spotId,null);assert.equal(c.latest('spotState').plate,'AX0000XA');c.latest('spotState').runner.success({SpotId:'',Name:'',RegistrationId:replacementUuid,Active:[{Id:'car',Plate:'AX0000XA',SpotName:'Tenth'}]});assert.equal(c.elements['spot-replacement-confirmation'].hidden,false);assert.equal(c.latest('parking'),undefined);c.elements['cancel-spot-replacement'].handlers.click();assert.equal(c.latest('parking'),undefined);assert.equal(c.elements['parking-plate'].value,'AX0000XA');
});
test('missing second closure in success/status never claims complete success and never automatically retries',()=>{
 const c=replacementClient();c.submit();replySpot(c,[{Id:'car',Plate:'NEW',SpotName:'Tenth'},{Id:'old',Plate:'OLD',SpotName:'Second'}]);confirmReplacement(c);c.latest('parking').runner.success({...protectedResult,Closed:[{Id:'old',CheckOut:protectedResult.CheckIn}]});assert.equal(c.elements['check-spot-registration'].hidden,false);assert.equal(c.elements['register-parking'].disabled,true);c.elements['check-spot-registration'].handlers.click();const req=c.latest('spotStatus');assert.deepEqual(Array.from(req.previousId),['car','old']);req.runner.success({NewFound:true,NewId:replacementUuid,NewPlate:'NEW',NewCheckIn:protectedResult.CheckIn,Previous:[{Id:'car',Found:true,CheckOut:''},{Id:'old',Found:true,CheckOut:protectedResult.CheckIn}]});assert.equal(c.elements['parking-plate'].value,'NEW');assert.equal(c.elements['register-parking'].disabled,true);assert.equal(c.requests.filter(r=>r.name==='parking').length,1);
 c.elements['check-spot-registration'].handlers.click();c.latest('spotStatus').runner.success({NewFound:true,NewId:replacementUuid,NewPlate:'NEW',NewCheckIn:protectedResult.CheckIn,Previous:[{Id:'car',Found:true,CheckOut:protectedResult.CheckIn},{Id:'old',Found:true,CheckOut:protectedResult.CheckIn}]});assert.equal(c.elements['parking-plate'].value,'');assert.equal(c.requests.filter(r=>r.name==='parking').length,1);
});

// TASK-014: explicit paging leaves the old limit defaults intact.
const pageResult=(records,totalCount,offset=0,snapshot='test-snapshot')=>({records,totalCount,offset,snapshot,limit:30,hasMore:totalCount>offset+records.length,tipsTotal:'0'});
const pageEntries=(start,count)=>Array.from({length:count},(_,i)=>({...entry,Id:'page-'+(start+i),Room:' 512 ',SpotId:2,SpotName:'Second',Tips:0}));
test('explicit pages return 30, 30 and a final partial page with accurate metadata and one read per request',()=>{
 const s=server(Array.from({length:67},(_,i)=>row(i,'CAR',i)));const page=(offset,snapshot)=>JSON.parse(JSON.stringify(s.ctx.searchParkings('CAR','all','',30,offset,snapshot)));
 const a=page(0);const b=page(30,a.snapshot);const c=page(60,a.snapshot);assert.deepEqual([a.records.length,b.records.length,c.records.length],[30,30,7]);assert.equal(new Set([...a.records,...b.records,...c.records].map(r=>r.Id)).size,67);assert.equal(a.totalCount,67);assert.equal(b.hasMore,true);assert.equal(c.hasMore,false);assert.equal(s.reads(),3);assert.match(a.snapshot,/^[a-f0-9]{64}$/);assert.equal(a.records[0].Id,'66');assert.equal(c.records[6].Id,'0');
 const empty=server().ctx.searchParkings('','all','',30,0);assert.equal(empty.totalCount,0);assert.equal(empty.hasMore,false);
});
test('pagination combines plate, all statuses and Kyiv date before offsets; daily tips ignore plate/status/page',()=>{
 const rows=Array.from({length:125},(_,i)=>{const r=row(i,i<100?'AA':'BB',i);r[2]='2026-11-25T22:30:00Z';r[3]=i%2?'2026-11-26T10:00:00Z':'';r[7]=0.1;return r;});rows.push(row('otherday','AA',0));
 const s=server(rows);for(const filter of ['parked','departed','all']){const total=filter==='all'?100:50;const a=s.ctx.searchParkings('AA',filter,'2026-11-26',30,0);assert.equal(a.totalCount,total);assert.equal(a.tipsTotal,'12.5');const b=s.ctx.searchParkings('AA',filter,'2026-11-26',30,30,a.snapshot);assert.equal(b.records.length,Math.min(total-30,30));assert.equal(b.tipsTotal,'12.5');assert.equal(b.hasMore,total>60);}
});
test('tied CheckIn values have deterministic Id ordering independent of sheet row order',()=>{
 const a=server([row('c','AA'),row('a','AA'),row('b','AA')]).ctx.searchParkings('AA','all','',2,0);assert.deepEqual(Array.from(a.records,r=>r.Id),['a','b']);
 const b=server([row('b','AA'),row('c','AA'),row('a','AA')]).ctx.searchParkings('AA','all','',2,2,a.snapshot);assert.deepEqual(Array.from(b.records,r=>r.Id),['c']);
});
test('insert, status change or edit between pages causes controlled reload before any shifted page is returned',()=>{
 const original=Array.from({length:70},(_,i)=>row(i,'AA',i));const a=server(original).ctx.searchParkings('AA','parked','',30,0);
 for(const kind of ['insert','checkout','edit']){const rows=original.map(r=>r.slice());if(kind==='insert')rows.push(row('new','AA',100));else if(kind==='checkout')rows[69][3]='2026-11-26T08:00:00Z';else rows[69][5]='777';const s=server(rows);assert.throws(()=>s.ctx.searchParkings('AA','parked','',30,30,a.snapshot),/JOURNAL_CHANGED/);}
});
test('invalid pagination is rejected; offset requires revision; duplicate Ids fail safely',()=>{
 const s=server([row('a','AA'),row('b','AA')]);for(const [limit,offset] of [[0,0],[101,0],[1.5,0],[30,-1],[30,1.5],['30',0]])assert.throws(()=>s.ctx.searchParkings('AA','all','',limit,offset),/параметри/);assert.throws(()=>s.ctx.searchParkings('AA','all','',30,1),/JOURNAL_CHANGED/);assert.throws(()=>server([row('a','AA'),row('a','AA')]).ctx.searchParkings('AA','all','',30,0),/дубльовані/);
});
test('client loads first page, appends next pages once and hides More after the last page',()=>{
 const c=journalClient();let req=c.latest('journal');assert.equal(req.limit,30);assert.equal(req.offset,0);req.runner.success(pageResult(pageEntries(0,30),67));assert.equal(c.elements['journal-more'].hidden,false);c.elements['journal-more'].handlers.click();req=c.latest('journal');assert.equal(req.offset,30);assert.equal(req.snapshot,'test-snapshot');c.elements['journal-more'].handlers.click();assert.equal(c.requests.filter(r=>r.name==='journal').length,2);assert.equal(c.elements['journal-more'].disabled,true);req.runner.success(pageResult(pageEntries(30,30),67,30));assert.equal(journalCards(c).length,60);c.elements['journal-more'].handlers.click();c.latest('journal').runner.success(pageResult(pageEntries(60,7),67,60));assert.equal(journalCards(c).length,67);assert.equal(c.elements['journal-more'].hidden,true);
 // The first page remains interactive after appending.
 c.loadEmployees();c.latest('spots').runner.success([{Id:2,Name:'Second'}]);
 journalCards(c)[0].children[0].children[0].handlers.click();assert.equal(c.latest('readEdit').id,'page-0');
});
test('filter/date/plate changes reset pagination and stale append callbacks cannot overwrite fresh results',()=>{
 for(const change of ['filter','date','plate','refresh']){const c=journalClient();c.latest('journal').runner.success(pageResult(pageEntries(0,30),80));c.elements['journal-more'].handlers.click();const stale=c.latest('journal');if(change==='filter')c.filter('all');else if(change==='date'){c.elements['journal-checkin-date'].value='2026-11-26';c.elements['journal-checkin-date'].handlers.change();}else if(change==='plate'){c.input('AA');c.tick();}else {stale.runner.success(pageResult(pageEntries(30,30),80,30));c.elements['refresh-journal'].handlers.click();}const current=c.latest(change==='plate'?'search':'journal');assert.equal(current.offset,0);stale.runner.success(pageResult(pageEntries(30,30),80,30));stale.runner.failure({});current.runner.success(pageResult(pageEntries(200,1),1));assert.equal(journalCards(c).length,1);assert.equal(c.elements['journal-status'].dataset.state,'success');assert.equal(c.elements['journal-more'].hidden,true);}
});
test('changed snapshot or duplicate page Ids trigger one read-only restart and no duplicate cards',()=>{
 for(const kind of ['server-change','duplicate']){const c=journalClient();c.latest('journal').runner.success(pageResult(pageEntries(0,30),60));c.elements['journal-more'].handlers.click();const req=c.latest('journal');if(kind==='server-change')req.runner.failure({message:'[JOURNAL_CHANGED] Journal changed'});else req.runner.success(pageResult(pageEntries(0,30),60,30));const fresh=c.latest('journal');assert.notEqual(fresh,req);assert.equal(fresh.offset,0);fresh.runner.success(pageResult(pageEntries(1,30),61));assert.equal(journalCards(c).length,30);assert.match(c.elements['journal-status'].textContent,/Журнал змінився/);assertNoClientWrites(c);}
});
test('append failure preserves visible cards and permits retrying the same offset without auto retry',()=>{
 const c=journalClient();c.latest('journal').runner.success(pageResult(pageEntries(0,30),40));c.elements['journal-more'].handlers.click();const req=c.latest('journal');req.runner.failure({message:'network'});assert.equal(journalCards(c).length,30);assert.equal(c.elements['journal-more'].disabled,false);assert.equal(c.requests.filter(r=>r.name==='journal').length,2);c.elements['journal-more'].handlers.click();assert.equal(c.latest('journal').offset,30);c.latest('journal').runner.success(pageResult(pageEntries(30,10),40,30));assert.equal(journalCards(c).length,40);
});
test('Room appears after Plate/Spot and before zero Tips, with unchanged lower rows and room colors',()=>{
 const c=journalClient();c.latest('journal').runner.success(pageResult(pageEntries(0,1),1));const card=journalCards(c)[0];const first=card.children[0];assert.equal(first.children[0].children[2].textContent,'512');assert.match(first.children[0].textContent,/AA0000Second512/);assert.equal(first.children[1].textContent,'0');assert.equal(card.children.length,4);assert.equal(card.classList.contains('room-low'),true);assert.match(html,/parking-card-room/);
});

test('query edits immediately disable More during debounce; late pages cannot restore the old list',()=>{
 const c=journalClient();c.latest('journal').runner.success(pageResult(pageEntries(0,30),60));c.elements['journal-more'].handlers.click();const stale=c.latest('journal');c.input('NEXT');assert.equal(c.elements['journal-more'].hidden,true);c.elements['journal-more'].handlers.click();assert.equal(c.requests.filter(r=>r.name==='journal').length,2);stale.runner.success(pageResult(pageEntries(30,30),60,30));c.tick();assert.equal(c.latest('search').offset,0);c.latest('search').runner.success(pageResult(pageEntries(100,1),1));assert.equal(journalCards(c).length,1);
});
test('checkout after appending resets to offset zero while preserving plate, state and date',()=>{
 const c=journalClient({confirm:true});c.input('AA');c.tick();c.elements['journal-checkin-date'].value='2026-11-24';c.elements['journal-checkin-date'].handlers.change();c.filter('all');c.latest('search').runner.success(pageResult(pageEntries(0,30),31));c.elements['journal-more'].handlers.click();c.latest('search').runner.success(pageResult(pageEntries(30,1),31,30));journalCards(c)[30].children[3].children[1].children[0].handlers.click();assert.equal(c.latest('checkout').id,'page-30');c.latest('checkout').runner.success({Id:'page-30',CheckOut:'2026-11-25T08:00:00Z'});const next=c.latest('search');assert.equal(next.offset,0);assert.equal(next.limit,30);assert.equal(next.query,'AA');assert.equal(next.filter,'all');assert.equal(next.checkInDate,'2026-11-24');
});

// TASK-019: read existing vehicle columns once, and render four presentation rows.

test('journal transports Brand and Model from existing reordered columns for recent and search',()=>{
 const h=['Model',...headers,'Brand'];
 const values={Id:'vehicle',Plate:'AX0000XA',CheckIn:'2026-11-24T08:00:00Z',CreatedBy:1,Brand:' Рено ',Model:' Сандеро '};
 const raw=h.map(k=>values[k]??'');const api=server([raw],{headers:h});
 for(const records of [api.recent(),api.search('AX').records]){
  const dto=JSON.parse(JSON.stringify(records[0]));assert.equal(dto.Brand,'Рено');assert.equal(dto.Model,'Сандеро');
 }
 const blank=server([headers.map(k=>values[k]??'')]).recent()[0];assert.equal(blank.Brand,'');assert.equal(blank.Model,'');
});
test('vehicle row handles full, partial, empty and legacy missing vehicle fields with no null/undefined labels',()=>{
 for(const [Brand,Model,label] of [['Рено','Сандеро','Рено Сандеро'],['Рено','','Рено'],['','Сандеро','Сандеро'],['','',''],[undefined,null,'']]){
  const c=editClient();c.latest('journal').runner.success([{...entry,Brand,Model}]);const card=journalCards(c)[0];
  assert.equal(card.children.length,4);assert.equal(card.children[1].children[0].textContent,label);
  assert.equal(card.children[1].children[1].textContent,'24:00');assert.equal(card.children[3].children[1].children.length,1);
  assert.ok(!card.textContent.includes('undefined'));assert.ok(!card.textContent.includes('null'));assertNoClientWrites(c);
 }
});
test('checkout updates the fourth row but leaves elapsed duration in the second row',()=>{
 const c=departureClient();const card=journalCards(c)[0];const duration=card.children[1].children[1];
 clickDeparture(c);c.latest('checkout').runner.success({Id:departureRecord.Id,CheckOut:'2026-11-25T08:05:00.000Z'});
 assert.equal(card.children[1].children[1],duration);assert.equal(duration.textContent,'01:05');
 assert.equal(card.children[3].children[1].children.length,1);assert.equal(card.children[3].children[1].children[0].tag,'time');
});
