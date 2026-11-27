import test from 'node:test';
import assert from 'node:assert/strict';
import {Client,ApiError,transfer,validateStatus,decimal,errorText} from './delta-web-client.mjs';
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
