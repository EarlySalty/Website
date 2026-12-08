import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const root=join(dirname(fileURLToPath(import.meta.url)),'..','..');
const read=p=>readFileSync(join(root,p),'utf8');
const SOURCES=[
  'dl-landing/community-clips/index.html',
  'dl-landing/community-clips/submit/index.html',
  'dl-landing/community-clips/vote/index.html',
  'dl-landing/community-clips/privacy/index.html',
  'dl-landing/src/delta-web-privacy.mjs',
  'dl-landing/src/delta-web-client.mjs',
  'dl-landing/src/delta-web-submit.mjs',
  'dl-landing/src/delta-web-vote.mjs',
  'dl-brand/ccs-header.mjs',
];

function sameOriginPaths(text){
  const found=new Set();
  for(const m of text.matchAll(/(?:href|src)="(\/[^"#]*)"/g))found.add(m[1]);
  for(const m of text.matchAll(/['`](\/community-clips\/[^'`]*)['`]/g))found.add(m[1]);
  return [...found].map(p=>p.split('?')[0]).filter(p=>!p.startsWith('//'));
}

function viteInputs(){
  return [...read('dl-landing/vite.config.js').matchAll(/:\s*'([^']+\.html)'/g)].map(m=>m[1]);
}

function caddyMatchers(){
  const snippet=read('deploy/caddy/community-clips.caddy');
  return [...snippet.matchAll(/^\s*(?:@\S+\s+)?path\s+(.+)$/gm)].flatMap(m=>m[1].trim().split(/\s+/));
}

function matchesCaddy(path,matchers){
  return matchers.some(m=>m.endsWith('*')?path.startsWith(m.slice(0,-1)):path===m);
}

function servedByVite(path,inputs){
  const file=path==='/'?'index.html':path.replace(/^\//,'').replace(/\/$/,'/index.html');
  return inputs.includes(file);
}

function servedByBrand(path){
  return path.startsWith('/brand/')&&existsSync(join(root,'dl-brand',path.slice('/brand/'.length)));
}

function servedByLanding(path){
  return /\.(png|jpe?g|svg|ico|webp|css|js|mjs)$/.test(path)&&existsSync(join(root,'dl-landing','public',path.slice(1)));
}

function unserved(){
  const inputs=viteInputs(), matchers=caddyMatchers();
  return SOURCES.flatMap(source=>sameOriginPaths(read(source))
    .filter(path=>!path.startsWith('/src/'))
    .filter(path=>!(servedByVite(path,inputs)||servedByBrand(path)||servedByLanding(path)||matchesCaddy(path,matchers)))
    .map(path=>source+': '+path));
}

test('the Caddy excerpt carries the Clip Studio backend matchers',()=>{
  const matchers=caddyMatchers();
  for(const m of ['/community-clips/login','/community-clips/session','/community-clips/self/*','/community-clips/studio/*','/twitch/impressum','/twitch/agb'])assert.ok(matchers.includes(m),m);
});

test('every same-origin link and API path of the Clip Studio pages has a server',()=>{
  assert.deepEqual(unserved(),[]);
});
