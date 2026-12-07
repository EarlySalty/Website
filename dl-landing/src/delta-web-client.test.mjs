import test from 'node:test';
import assert from 'node:assert/strict';
import {Client,ApiError,transfer,validateStatus,decimal,errorText,reimportCommand,definiteRejection,nextAction} from './delta-web-client.mjs';
const op='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const status=(offset,phase='uploading')=>({operation_id:op,phase,offset:String(offset),chunk_bytes:2});
const envelope=(data)=>new Response(JSON.stringify({data,request_id:'fixture'}),{status:200,headers:{'Content-Type':'application/json'}});
test('resume reads server offset, sends only remaining bytes, completes once',async()=>{
  const calls=[];
  const client={request:async(path,opt)=>{calls.push([path,opt]);return opt.method==='PATCH'?status(opt.offset+opt.body.size):status(6,'quarantined');}};
  const file=new Blob(['abcdef']);
  const v=await transfer(client,op,file,status(2));
  assert.equal(v.phase,'quarantined');
  assert.deepEqual(calls.map(c=>c[1].offset),[2,4,undefined]);
  assert.equal(await calls[0][1].body.text(),'cd');assert.equal(await calls[1][1].body.text(),'ef');
  assert.equal(calls[2][1].method,'POST');
});
test('failed chunk is not replayed or completed blindly',async()=>{
  const calls=[];const client={request:async(p,o)=>{calls.push(o);throw new ApiError(503,'media_busy');}};
  await assert.rejects(transfer(client,op,new Blob(['abcd']),status(0)),e=>e.code==='media_busy');
  assert.equal(calls.length,1);
});
test('stale or foreign offset and operation rejected',async()=>{
  const client={request:async()=>status(1)};
  await assert.rejects(transfer(client,op,new Blob(['abcd']),status(0)),e=>e.status===409);
  assert.throws(()=>validateStatus({...status(0),operation_id:'foreign'},op));
  assert.throws(()=>decimal('01'));assert.throws(()=>decimal('9007199254740992'));
});
test('CSRF is same-origin, never mutation-retried, busy and size errors distinct',async()=>{
  const calls=[];const client=new Client(async(url,init)=>{calls.push({url,init});return url.endsWith('/session')?new Response(JSON.stringify({csrf_token:'fixture'})):envelope(status(0));});
  await assert.rejects(client.request('/community-clips/submit/api/operations',{method:'POST',body:{}}),e=>e.status===401);
  await client.session();await client.request('/community-clips/submit/api/operations',{method:'POST',body:{operation_id:op}});
  assert.equal(calls[1].init.headers['X-CSRF-Token'],'fixture');
  assert.equal(calls[1].init.credentials,'same-origin');assert.equal(calls[1].init.cache,'no-store');
  await assert.rejects(client.request('//foreign.invalid/submit'));
  assert.notEqual(errorText(new ApiError(413,'limit')),errorText(new ApiError(503,'media_busy')));
  assert.notEqual(errorText(new ApiError(403,'forbidden')),errorText(new ApiError(503,'media_busy')));
});
test('actual website GET retries explicit media_busy only, then fresh rights denial',async()=>{
 const calls=[],sleeps=[];let now=0;const clock={now:()=>now,sleep:async ms=>{sleeps.push(ms);now+=ms;}};
 const error=(status,code)=>new Response(JSON.stringify({code}),{status,headers:{'Content-Type':'application/json','Retry-After':'1'}});
 const client=new Client(async(url,init)=>{calls.push([url,init]);return calls.length===1?error(503,'media_busy'):error(403,'forbidden');},clock);
 const path='/community-clips/submit/api/operations/'+op;
 await assert.rejects(client.request(path),e=>e.status===403);
 assert.equal(calls.length,2);assert.deepEqual(sleeps,[1000]);assert.equal(calls[0][0],calls[1][0]);assert.equal(calls[1][1].credentials,'same-origin');
 for(const [status,code,method] of [[413,'limit','GET'],[503,'unknown','GET'],[503,'media_busy','POST']]){
  let n=0;const c=new Client(async()=>{n++;return error(status,code);},clock);c.csrf='fixture';await assert.rejects(c.request(path,{method}),e=>e.status===status);assert.equal(n,1);
 }
});
test('reviewed and processing are non-upload phases; bounded 4 MiB chunk',()=>{
 assert.equal(validateStatus({...status(6,'reviewed'),chunk_bytes:0},op).phase,'reviewed');
 assert.equal(validateStatus({...status(6,'processing'),chunk_bytes:4194304},op).chunkBytes,4194304);
 assert.throws(()=>validateStatus({...status(0),chunk_bytes:4194305},op));
 assert.equal(validateStatus({...status(0,'failed'),reason_code:'too_long'},op).reasonCode,'too_long');
 assert.equal(validateStatus({...status(0,'processing'),reason_code:null},op).reasonCode,null);
 assert.equal(validateStatus(status(0,'processing'),op).reasonCode,null);
 assert.throws(()=>validateStatus({...status(0,'failed'),reason_code:'<b>'},op));
});


test('reimport only confirms the exact current prospective upload offer',()=>{
 const offer={generation:op,policy_revision:2,license_version:'v2',license_policy_revision:3,wording_hash:'a'.repeat(64)};
 const status={allowed_actions:['reimport_consent'],reimport_generation:op,reimport_ready:false,reimport_offer:offer};
 assert.deepEqual(reimportCommand(status),{action:'reimport_consent',confirmed:true,prospective_only:true,offer});
 for(const v of [{...status,reimport_ready:true},{...status,reimport_generation:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'},{...status,allowed_actions:['dm_opt_in']},{...status,reimport_offer:{...offer,wording_hash:'invalid'}},{...status,reimport_offer:{...offer,policy_revision:0}},null])assert.equal(reimportCommand(v),null);
});

test('default fetcher is never invoked with the client as receiver',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=function(){if(this!==undefined&&this!==globalThis)throw new TypeError('Illegal invocation');return Promise.resolve(new Response(JSON.stringify({csrf_token:'t'}),{status:200}));};
 try{const c=new Client();await c.session();assert.equal(c.csrf,'t');}finally{globalThis.fetch=original;}
});

test('only server 4xx answers count as definite rejections',()=>{
 for(const status of [400,401,403,404,409,413,422,499])assert.equal(definiteRejection(new ApiError(status)),true);
 for(const e of [new ApiError(500),new ApiError(503,'media_busy'),new ApiError(503),new ApiError(),new ApiError(0),new ApiError(399),new TypeError('Failed to fetch'),new Error('path'),{status:409},null,undefined])assert.equal(definiteRejection(e),false);
});

test('every submission phase maps to exactly one automatic next step',()=>{
 assert.equal(nextAction('uploading'),'resume');
 assert.equal(nextAction('processing'),'import');
 assert.equal(nextAction('reviewed'),'complete');
 for(const phase of ['quarantined','review'])assert.equal(nextAction(phase),'wait');
 for(const phase of ['accepted','rejected','failed'])assert.equal(nextAction(phase),'done');
});

test('one approved checkbox sets every attestation field the submit API requires',async()=>{
 const {attestationFields,attestationLabel}=await import('./delta-web-client.mjs');
 assert.deepEqual(attestationFields(true),{age_18:true,rights_confirmed:true,third_party_rights:true,music_cleared:true,scope_confirmed:true});
 assert.deepEqual(Object.values(attestationFields(false)),[false,false,false,false,false]);
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../community-clips/submit/index.html',import.meta.url),'utf8');
 assert.ok(html.includes('name="attestation" required> '+attestationLabel+'</label>'));
});

test('static license text is shown only for the server license version it names',async()=>{
 const {licenseMatches,licenseVersion}=await import('./delta-web-client.mjs');
 assert.equal(licenseVersion,'ddc-v1');
 assert.equal(licenseMatches('ddc-v1'),true);
 for(const v of ['ddc-v2','v1','DDC-V1','',undefined,null,1])assert.equal(licenseMatches(v),false);
});

test('credit opt-out always sends empty credit strings, otherwise the entered values',async()=>{
 const {creditFields}=await import('./delta-web-client.mjs');
 assert.deepEqual(creditFields({optOut:true,name:'Nani',platform:'Twitch'}),{credit_opt_out:true,credit_name:'',credit_platform:''});
 assert.deepEqual(creditFields({optOut:false,name:'Nani',platform:'Twitch'}),{credit_opt_out:false,credit_name:'Nani',credit_platform:'Twitch'});
 assert.deepEqual(creditFields({optOut:'yes',name:'Nani',platform:'Twitch'}).credit_opt_out,false);
});
