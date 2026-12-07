'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),{join}=require('node:path'),{tmpdir}=require('node:os');
const {LocalLogs}=require('../local-logs.cjs'),{redact}=require('../request-detail.cjs');
const at='2026-12-08T00:00:00Z',e=(type,payload)=>({type,payload,timestamp:at});
const context=id=>e('turn_context',{turn_id:id,model:'model',effort:'high'});
const usage=(id,turn='a')=>e('token_usage_record',{response_id:id,turn_id:turn,usage:{input_tokens:10,output_tokens:2,total_tokens:12}});
const message=(text,role='assistant')=>e('response_item',{type:'message',role,content:[{type:'output_text',text}]});
async function fixture(t,events){const home=await fs.mkdtemp(join(tmpdir(),'detail-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));await fs.mkdir(join(home,'sessions'));const path=join(home,'sessions','test.jsonl');await fs.writeFile(path,events.map(x=>JSON.stringify(x)).join('\n'));const reader=new LocalLogs(home);await reader.scan(true);return {reader,path,home};}
async function full(reader,id,view='json'){let offset=0,result='';do{const p=await reader.detail({id,view,offset});result+=p.text;offset=p.nextOffset;}while(offset!==null);return result;}
test('request interval excludes previous/next response and unrelated explicit turns',async t=>{
 const {reader}=await fixture(t,[context('a'),message('one'),usage('r1'),message('two'),e('response_item',{type:'message',role:'assistant',turn_id:'other',content:'unrelated'}),usage('r2'),context('b'),message('three'),usage('r3','b')]);
 const data=await full(reader,'r2');assert(data.includes('two'));assert(!data.includes('one'));assert(!data.includes('three'));assert(!data.includes('unrelated'));assert.equal(JSON.parse(data).correlation,'local-interval');
});
test('full 6MiB content read despite metadata scanner line limit; lossless pages',async t=>{
 const text='Thông tin 🐈 '.repeat(400000);const {reader}=await fixture(t,[context('a'),message(text),usage('large')]);
 const result=await full(reader,'large','response');assert(result.includes(text));assert(!result.includes('\uFFFD'));
});
test('known secrets redacted in object fields, embedded JSON, prose and all tabs',async t=>{
 const secret='sk-proj-'+ 'A'.repeat(35),jwt='eyJhbGciOiJIUzI1NiJ9.payload.signature';
 const {reader}=await fixture(t,[context('a'),message(`Bearer abcdef ${secret} ${jwt} password=hello`),e('response_item',{type:'function_call',arguments:JSON.stringify({access_token:'secret123',headers:{Authorization:'Bearer dangerous'},count:5})}),usage('safe')]);
 for(const view of ['data','response','json']){const content=await full(reader,'safe',view);for(const value of [secret,jwt,'abcdef','secret123','dangerous','hello'])assert(!content.includes(value));assert(content.includes('Đã ẩn'));}
 assert.equal(redact({total_tokens:3,input_tokens:2,refresh_token:'secret'}).total_tokens,3);
});
test('deleted request, invalid IDs and symlink replacement fail closed',async t=>{
 const {reader,path,home}=await fixture(t,[context('a'),message('own'),usage('r')]);
 await assert.rejects(reader.detail({id:'../../secret'}));await assert.rejects(reader.detail({id:5}));
 const other=join(home,'outside');await fs.writeFile(other,'secret');await fs.unlink(path);await fs.symlink(other,path);await assert.rejects(reader.detail({id:'r'}));
});
test('incremental scanner creates byte-accurate request ranges and malformed lines warn',async t=>{
 const {reader,path}=await fixture(t,[context('a'),message('first'),usage('r1')]);
 await fs.appendFile(path,'\nmalformed\n'+[message('second'),usage('r2')].map(x=>JSON.stringify(x)).join('\n'));await reader.scan(true);
 const result=JSON.parse(await full(reader,'r2'));assert(result.events.some(x=>JSON.stringify(x).includes('second')));assert(!JSON.stringify(result).includes('first'));assert.equal(result.warnings.length,1);
});
test('legacy usage intervals do not absorb other requests',async t=>{
 const count=n=>e('event_msg',{type:'token_count',info:{total_token_usage:{total_tokens:n},last_token_usage:{total_tokens:10}}});
 const {reader}=await fixture(t,[context('a'),message('legacy one'),count(10),message('legacy two'),count(20)]);
 const rows=[...reader.files.values()][0].records;
 const text=await full(reader,rows[1].id);assert(text.includes('legacy two'));assert(!text.includes('legacy one'));
});

test('provider-prefixed and camelCase credential fields are hidden without hiding token usage',()=>{
 const result=redact({OPENAI_API_KEY:'a',MB_PASSWORD:'b',refreshToken:'c',input_tokens:5,totalTokens:7});assert.equal(result.input_tokens,5);assert.equal(result.totalTokens,7);for(const key of ['OPENAI_API_KEY','MB_PASSWORD','refreshToken'])assert(result[key].includes('Đã ẩn'));
});
