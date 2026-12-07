import {Client,ApiError,uuid,decimal,errorText,validateStatus,transfer,fileDigest,operationStep,definiteRejection,attestationFields,licenseMatches,creditFields} from './delta-web-client.mjs';
const el=id=>document.getElementById(id), form=el('submission'), status=el('status'), progress=el('progress');
const client=new Client();
let cfg=null, busy=false;
const storageKey='ccs-submit-operation-v1', trackedKey='ccs-submit-tracked-v1';
function newOperation(){const id=crypto.randomUUID();form.elements.operation.value=id;try{sessionStorage.setItem(storageKey,id);}catch{} return id;}
let trackedId=(()=>{let id;try{id=sessionStorage.getItem(trackedKey);}catch{}return uuid(id)?id:null;})();
const tracked=()=>trackedId;
function track(id){trackedId=id;try{if(id)sessionStorage.setItem(trackedKey,id);else sessionStorage.removeItem(trackedKey);}catch{}}
function target(){return tracked()||form.elements.operation.value;}
function existingOperation(){let id;try{id=sessionStorage.getItem(storageKey);}catch{}if(uuid(id)){form.elements.operation.value=id;return id;}return newOperation();}
const message=s=>{status.textContent=s;};
function setBusy(value){busy=value;for(const e of [...form.elements,el('check'),el('finish')])e.disabled=value;}
const labels={uploading:'Upload wartet auf weitere Daten.',quarantined:'Datei in Quarantäne; keine Freigabe.',processing:'Medienprüfung läuft.',review:'Wartet auf redaktionelle Prüfung.',reviewed:'Positiv geprüft. Einreichung kann verbindlich abgeschlossen werden.',accepted:'Einreichung wurde bestätigt.',rejected:'Einreichung wurde abgelehnt.',failed:'Verarbeitung fehlgeschlagen.'};
const reasons={unavailable:'Der Clip ist nicht öffentlich abrufbar oder wurde gelöscht. Bitte prüfe den Link.',too_large:'Der Clip ist größer als erlaubt und wurde nicht übernommen.',too_long:'Der Clip ist länger als 10 Minuten und wurde nicht übernommen.',unsupported:'Dieser Link wird nicht unterstützt, zum Beispiel ein Livestream oder eine Playlist.',media_rejected:'Das Video hat die Medienprüfung nicht bestanden, etwa wegen zu geringer Auflösung (mindestens 720p) oder eines defekten Formats.',download_failed:'Der Clip konnte auch nach mehreren Versuchen nicht geladen werden. Bitte reiche ihn später erneut ein.',expired:'Der Vorgang ist abgelaufen, bevor der Clip geladen werden konnte. Bitte reiche ihn erneut ein.'};
function reasonText(s){return s.phase==='failed'&&s.reasonCode?' '+(reasons[s.reasonCode]??'Bitte reiche den Clip erneut ein.'):'';}
function settle(s,op){
  const step=operationStep(s.phase);
  if(step==='resume')return;
  if(step==='done'){if(tracked()===op)track(null);}else track(op);
  if(form.elements.operation.value===op)newOperation();
}
function show(v,op){const s=validateStatus(v,op);progress.max=1;progress.value=0;message('Vorgang '+op+': '+labels[s.phase]+reasonText(s)+(s.phase==='uploading'?' Bisher übertragen: '+s.offset+' Bytes.':''));settle(s,op);return s;}
function credit(){const off=form.elements.credit_opt_out.checked;el('credit-fields').hidden=off;for(const name of ['credit_name','credit_platform']){const input=form.elements[name];input.required=!off;input.disabled=off||busy;}}
function kind(){const file=form.elements.kind.value==='file';el('file-fields').hidden=!file;el('link-fields').hidden=file;form.elements.file.required=file;form.elements.url.required=!file;credit();}
form.elements.kind.addEventListener('change',kind);
form.elements.credit_opt_out.addEventListener('change',credit);
async function boot(){
  try{
    await client.session();
    existingOperation();el('operation-actions').hidden=false;
    cfg=await client.request('/community-clips/submit/api/config');
    if(!cfg || !licenseMatches(cfg.license_version) || !Number.isSafeInteger(cfg.policy_revision) || cfg.policy_revision<=0 || !/^[0-9a-f]{64}$/.test(cfg.wording_hash) || !Array.isArray(cfg.providers))throw new ApiError(503);
    const url=new URL(cfg.license_url);
    if(url.protocol!=='https:'||url.username||url.password)throw new ApiError(503);
    el('license').href=url.href;
    const source=form.elements.kind;
    source.replaceChildren();
    if(cfg.file_upload===true){decimal(cfg.max_upload_bytes);source.add(new Option('Originaldatei','file'));}
    for(const [id,label] of [['twitch','Twitch'],['youtube','YouTube'],['medal','Medal']]){
      if(cfg.providers.includes(id))source.add(new Option(label,id));
    }
    if(!source.options.length){message('Einreichungen sind noch nicht freigegeben.');return;}
    kind();form.hidden=false;message('Bitte Quelle und Nennung angeben und die Nutzungsfreigabe bestätigen.');
  }catch(e){form.hidden=true;message(errorText(e));}
}
form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!cfg)return;
  const op=form.elements.operation.value;
  if(!uuid(op))return;
  const data=new FormData(form), file=form.elements.file.files[0];
  const selected=String(data.get('kind'));
  const previous=tracked();
  if(previous&&previous!==op&&!confirm('Vorgang '+previous+' wartet noch auf Prüfung oder Abschluss. Trotzdem einen neuen Clip einreichen? Der andere Vorgang wird dadurch nicht gelöscht, ist hier aber nicht mehr abrufbar.'))return;
  let created=false;
  setBusy(true);
  try{
    let source;
    if(selected==='file'){
      if(!file||file.size<=0||file.size>decimal(cfg.max_upload_bytes))throw new ApiError(413);
      message('Prüfsumme der Originaldatei wird berechnet …');
      source={kind:'file',filename:file.name,size_bytes:String(file.size),sha256:await fileDigest(file)};
    }else{
      if(!cfg.providers.includes(selected))throw new ApiError(403);
      source={kind:'link',provider:selected,url:String(data.get('url'))};
    }
    const input={operation_id:op,license_version:cfg.license_version,policy_revision:cfg.policy_revision,wording_hash:cfg.wording_hash,...attestationFields(data.has('attestation')),...creditFields({optOut:form.elements.credit_opt_out.checked,name:form.elements.credit_name.value,platform:form.elements.credit_platform.value}),source};
    await client.ensureSession();track(op);
    const initial=await client.request('/community-clips/submit/api/operations',{method:'POST',body:input});
    created=true;
    const s=show(initial,op);
    if(source.kind==='file'&&s.phase==='uploading'){
      const done=await transfer(client,op,file,initial,(n,total)=>{progress.max=total;progress.value=n;message('Upload: '+Math.floor(n*100/total)+' %');});
      show(done,op);
    } else if(s.phase==='reviewed') {
      show(await client.request('/community-clips/submit/api/operations/'+op+'/complete',{method:'POST'}),op);
    }
  }catch(e){if(!created&&definiteRejection(e)&&e.status!==409&&tracked()===op)track(previous);message(errorText(e)+(tracked()===op?' Vorgang '+op+' bleibt zur Prüfung erhalten.':''));}finally{setBusy(false);kind();}
});
el('check').addEventListener('click',async()=>{
  if(busy)return;setBusy(true);
  try{const op=target();show(await client.request('/community-clips/submit/api/operations/'+op),op);}
  catch(e){message(errorText(e));}finally{setBusy(false);kind();}
});
el('finish').addEventListener('click',async()=>{
  if(busy)return;setBusy(true);
  try{const op=target(), current=await client.request('/community-clips/submit/api/operations/'+op);
    const s=show(current,op);
    if(s.phase==='reviewed'||s.phase==='processing'){await client.ensureSession();show(await client.request('/community-clips/submit/api/operations/'+op+'/complete',{method:'POST'}),op);}
  }catch(e){message(errorText(e));}finally{setBusy(false);kind();}
});
el('reset').addEventListener('click',()=>{
  if(busy||!confirm('Neuen Vorgang beginnen? Der vorherige Vorgang wird dadurch nicht gelöscht.'))return;
  form.reset();newOperation();track(null);kind();message('Neuer Vorgang. Bitte Angaben erneut bestätigen.');progress.max=1;progress.value=0;
});
window.addEventListener('pagehide',()=>{client.csrf=null;});
window.addEventListener('pageshow',e=>{if(!e.persisted)return;if(cfg)void client.session().catch(err=>message(errorText(err)));else void boot();});
void boot();
