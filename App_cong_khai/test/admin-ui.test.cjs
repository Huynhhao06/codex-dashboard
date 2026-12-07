'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../ui/admin.js'),'utf8');
class Element{
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.attributes={};this.hidden=false;this.disabled=false;this.value='';}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;this.textContent='';}
 setAttribute(k,v){this.attributes[k]=v;}
 removeAttribute(k){delete this.attributes[k];}
 querySelector(selector){return this.children.flatMap(n=>[n,...n.all()]).find(n=>selector==='button'?n.tag==='button':n.tag==='a');}
 all(){return this.children.flatMap(n=>[n,...n.all()]);}
 createTHead(){const n=new Element('thead');this.append(n);return n;}
 createTBody(){const n=new Element('tbody');this.append(n);return n;}
 insertRow(){const n=new Element('tr');this.append(n);return n;}
 insertCell(){const n=new Element('td');this.append(n);return n;}
 reset(){}
 showModal(){this.open=true;}
 close(){this.open=false;}
}
function setup({authorized=true}={}){
 const ids=new Map(),events={},calls=[];
 const $=id=>{if(!ids.has(id))ids.set(id,new Element('div'));return ids.get(id);};
 const tab=new Element('a');tab.hidden=!authorized;$('tabs').append(tab);
 for(const id of ['add-tokens','ban-user'])$(id).append(new Element('button'));
 const location={hash:'#users'};
 const window={addEventListener:(type,fn)=>events[type]=fn,desktop:{admin:(action,payload)=>new Promise((resolve,reject)=>calls.push({action,payload,resolve,reject}))}};
 let count=0;
 vm.runInNewContext(source,{$,node:(tag,text,cls)=>Object.assign(new Element(tag,text),{className:cls}),window,location,MutationObserver:class{observe(){}},date:x=>x,tokenText:x=>Number.isSafeInteger(x)?String(x):'—',compactTokens:x=>Number.isSafeInteger(x)?String(x):'—',crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++count).padStart(12,'0')}`}});
 return {$,events,calls,tab,location};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const row={id:'acc_test',balanceTokens:1500,deviceCount:2,status:'active',lastSeenAt:'2026-12-08T00:00:00Z'};
const submit={preventDefault(){}};
function text(el){return [el.textContent,...el.children.map(text)].join(' ');}
function details(h){return h.$('admin-rows').all().find(el=>el.tag==='button');}

test('admin tab denies loading without server-granted role',()=>{
 const h=setup({authorized:false});assert.equal(h.calls.length,0);h.events.hashchange();assert.equal(h.calls.length,0);
});
test('stale failures cannot replace newer account results or data after signout',async()=>{
 const h=setup();assert.equal(h.calls.length,1);
 h.$('admin-search').onsubmit(submit);assert.equal(h.calls.length,2);
 h.calls[1].resolve({rows:[row],total:1});await tick();
 h.calls[0].reject(Error('old network error'));await tick();assert.match(text(h.$('admin-rows')),/acc_test/);
 h.$('admin-search').onsubmit(submit);h.tab.hidden=true;h.events['wallet-signout']();
 h.calls[2].resolve({rows:[row],total:1});await tick();assert.equal(h.$('admin-rows').children.length,0);
});
test('details show actual account state and last contact without inventing online status',async()=>{
 const h=setup();h.calls[0].resolve({rows:[{...row,status:'unexpected'}],total:1});await tick();
 assert.match(text(h.$('admin-rows')),/Chưa xác định/);details(h).onclick();
 assert.match(text(h.$('admin-facts')),/2026-12-08/);assert.match(text(h.$('admin-facts')),/Chưa có dữ liệu phiên trực tiếp/);
});
test('token credit blocks concurrent actions and reuses idempotency key after uncertain failure',async()=>{
 const h=setup();h.calls[0].resolve({rows:[row],total:1});await tick();details(h).onclick();
 h.$('credit-amount').valueAsNumber=1234;
 const attempt=h.$('add-tokens').onsubmit(submit);assert.equal(h.calls.length,2);assert.equal(h.calls[1].action,'credit');
 h.$('ban-reason').value='Test reason';await h.$('ban-user').onsubmit(submit);assert.equal(h.calls.length,2);
 h.calls[1].reject(Error('connection lost'));await attempt;
 h.$('account-dialog').close();details(h).onclick();h.$('credit-amount').valueAsNumber=1234;
 const retry=h.$('add-tokens').onsubmit(submit);assert.equal(h.calls.length,3);
 assert.equal(h.calls[1].payload.requestId,h.calls[2].payload.requestId);
 h.calls[2].resolve({cancelled:true});await retry;assert.equal(h.$('account-dialog').open,true);
 assert.match(text(h.$('account-dialog').children.find(el=>el.id==='admin-action-status')),/Đã hủy/);
});
test('invalid token counts never leave renderer and banned accounts cannot be banned again',async()=>{
 const h=setup();h.calls[0].resolve({rows:[{...row,status:'banned'}],total:1});await tick();details(h).onclick();
 assert.equal(h.$('ban-user').querySelector('button').disabled,true);
 h.$('credit-amount').valueAsNumber=Number.MAX_SAFE_INTEGER+1;await h.$('add-tokens').onsubmit(submit);assert.equal(h.calls.length,1);
});
