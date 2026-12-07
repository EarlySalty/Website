import {mediaBusyGet} from './delta-web-media-retry.mjs';
export const licenseVersion='ddc-v1';
export const licenseMatches=v=>v===licenseVersion;
export const attestationLabel='Ich bin mindestens 18 Jahre alt, habe die Rechte an diesem Clip und erteile die Nutzungsfreigabe (Version 1) für Community-Videos der Deutschen Deadlock Community.';
export function attestationFields(confirmed){const v=confirmed===true;return {age_18:v,rights_confirmed:v,third_party_rights:v,music_cleared:v,scope_confirmed:v};}
export function creditFields({optOut,name,platform}){const v=optOut===true;return {credit_opt_out:v,credit_name:v?'':String(name??''),credit_platform:v?'':String(platform??'')};}
export const uuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function decimal(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) throw new Error('Ungültige Serverantwort.');
  const n=Number(value);
  if(!Number.isSafeInteger(n))throw new Error('Ungültige Serverantwort.');
  return n;
}
export class ApiError extends Error{
  constructor(status, code){super(code || 'unavailable');this.status=status;this.code=code;}
}
export function definiteRejection(e){return e instanceof ApiError&&Number.isInteger(e.status)&&e.status>=400&&e.status<500;}
export function nextAction(phase){
  if(phase==='uploading')return 'resume';
  if(phase==='processing')return 'import';
  if(phase==='reviewed')return 'complete';
  if(['accepted','rejected','failed'].includes(phase))return 'done';
  return 'wait';
}
export function errorText(e){
  if(e.status===401)return 'Bitte melde dich mit Discord an.';
  if(e.status===403)return 'Keine Berechtigung oder Funktion derzeit gesperrt.';
  if(e.status===404)return 'Dieser Vorgang ist nicht verfügbar.';
  if(e.status===409)return 'Der Vorgang oder die Nutzungsbedingungen haben sich geändert. Bitte aktuellen Stand prüfen.';
  if(e.status===413)return 'Die erlaubte Dateigröße oder Speichermenge wurde überschritten.';
  if(e.status===422)return 'Bitte überprüfe die eingegebenen Angaben.';
  if(e.status===503&&e.code==='media_busy')return 'Die Medienverarbeitung ist ausgelastet. Prüfe den Vorgang, bevor du ihn fortsetzt.';
  return 'Der Dienst ist derzeit nicht verfügbar. Prüfe den Vorgang vor einer erneuten Anfrage.';
}
export class Client{
  constructor(fetcher=globalThis.fetch,retryClock={}){this.fetcher=(url,init)=>fetcher(url,init);this.retryClock=retryClock;this.csrf=null;}
  async session(){
    const res=await this.fetcher('/community-clips/session',{credentials:'same-origin',cache:'no-store',redirect:'error'});
    if(!res.ok)throw new ApiError(res.status);
    const value=await res.json();
    const token=value.csrf_token ?? value.data?.csrf_token;
    if(typeof token!=='string'||!token)throw new ApiError(503);
    this.csrf=token;
  }
  async ensureSession(){if(!this.csrf)await this.session();}
  async request(path,{method='GET',body,offset}={}){
    if(!/^\/community-clips\/(submit|vote|self\/privacy)\/api\/[a-zA-Z0-9/_-]+$/.test(path))throw new Error('path');
    const headers={Accept:'application/json'};
    if(method!=='GET'){
      if(!this.csrf)throw new ApiError(401);
      headers['X-CSRF-Token']=this.csrf;
      if(offset!==undefined){
        headers['Content-Type']='application/offset+octet-stream';
        headers['Upload-Offset']=String(offset);
      }else if(body!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(body);}
    }
    const res=await mediaBusyGet(this.fetcher,path,{method,headers,body,credentials:'same-origin',cache:'no-store',redirect:'error'},this.retryClock);
    const data=await res.json().catch(()=>null);
    if(!res.ok)throw new ApiError(res.status,data?.code);
    if(!data || !Object.hasOwn(data,'data') || typeof data.request_id!=='string')throw new ApiError(503);
    return data.data;
  }
}
export function validateStatus(v,op){
  if(v?.operation_id!==op || !['uploading','quarantined','processing','review','reviewed','accepted','rejected','failed'].includes(v.phase))throw new ApiError(503);
  const offset=decimal(v.offset);
  if(!Number.isSafeInteger(v.chunk_bytes)||v.chunk_bytes<0||v.chunk_bytes>4194304)throw new ApiError(503);
  const reason=v.reason_code??null;
  if(reason!==null&&(typeof reason!=='string'||!/^[a-z_]{1,32}$/.test(reason)))throw new ApiError(503);
  return {phase:v.phase,offset,chunkBytes:v.chunk_bytes,reasonCode:reason};
}
export async function transfer(client,op,file,initial,onProgress=()=>{}){
  if(!uuid(op))throw new Error('operation');
  const path='/community-clips/submit/api/operations/'+op;
  let current=validateStatus(initial,op);
  if(current.phase!=='uploading')return initial;
  if(current.offset>file.size||current.chunkBytes===0)throw new ApiError(503);
  while(current.offset<file.size){
    const end=Math.min(current.offset+current.chunkBytes,file.size);
    const next=await client.request(path,{method:'PATCH',body:file.slice(current.offset,end),offset:current.offset});
    const status=validateStatus(next,op);
    if(status.offset!==end || status.phase!=='uploading')throw new ApiError(409);
    current=status;
    onProgress(current.offset,file.size);
  }
  return client.request(path+'/complete',{method:'POST'});
}
export async function fileDigest(file){
  if(file.size>128*1024*1024)throw new ApiError(413);
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

export function reimportCommand(v) {
  const o=v?.reimport_offer;
  if(!Array.isArray(v?.allowed_actions)||!v.allowed_actions.includes('reimport_consent')||
     v.reimport_ready!==false||!uuid(v.reimport_generation)||!o||
     o.generation!==v.reimport_generation||o.generation==='00000000-0000-0000-0000-000000000000'||
     !Number.isSafeInteger(o.policy_revision)||o.policy_revision<=0||
     !Number.isSafeInteger(o.license_policy_revision)||o.license_policy_revision<=0||
     typeof o.license_version!=='string'||!o.license_version||o.license_version.length>40||
     typeof o.wording_hash!=='string'||!/^[0-9a-f]{64}$/.test(o.wording_hash))return null;
  return {action:'reimport_consent',confirmed:true,prospective_only:true,offer:{
    generation:o.generation,policy_revision:o.policy_revision,license_version:o.license_version,
    license_policy_revision:o.license_policy_revision,wording_hash:o.wording_hash}};
}
