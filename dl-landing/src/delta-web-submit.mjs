import {Client,ApiError,uuid,decimal,errorText,validateStatus,transfer,fileDigest,nextAction,definiteRejection,attestationFields,licenseMatches,creditFields} from './delta-web-client.mjs';
const el=id=>document.getElementById(id);
const form=el('submission'),status=el('status'),progress=el('progress'),bar=el('progress-bar'),send=el('send'),result=el('result');
const client=new Client();
const draftKey='ccs-submit-operation-v1',pendingKey='ccs-submit-pending-v2',legacyKey='ccs-submit-tracked-v1',fieldsKey='ccs-submit-fields-v1';
const base='/community-clips/submit/api/operations';
const triggered=new Set(),completing=new Map();
let cfg=null,busy=false,timer=null,watch=null,gen=0,inflight=null,touched=false;
const store={get(k){try{return sessionStorage.getItem(k);}catch{return null;}},set(k,v){try{if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,v);}catch{}}};
const reasons={unavailable:'Der Clip ist nicht öffentlich abrufbar oder wurde gelöscht. Bitte prüfe den Link.',too_large:'Der Clip ist größer als erlaubt und wurde nicht übernommen.',too_long:'Der Clip ist länger als 10 Minuten und wurde nicht übernommen.',unsupported:'Dieser Link wird nicht unterstützt, zum Beispiel ein Livestream oder eine Playlist.',media_rejected:'Das Video hat die Medienprüfung nicht bestanden, etwa wegen zu geringer Auflösung (mindestens 720p) oder eines defekten Formats.',download_failed:'Der Clip konnte auch nach mehreren Versuchen nicht geladen werden. Bitte reiche ihn später erneut ein.',expired:'Der Vorgang ist abgelaufen, bevor der Clip geladen werden konnte. Bitte reiche ihn erneut ein.'};
const views={
  import:['Clip wird verarbeitet','Wir verarbeiten den Clip und prüfen ihn. Das dauert meist nur einen Moment.','wait'],
  wait:['Clip ist eingegangen','Die Redaktion schaut ihn sich jetzt an.','ok'],
  accepted:['Clip eingereicht','Danke, deine Einreichung ist abgeschlossen.','ok'],
  rejected:['Nicht übernommen','Die Redaktion hat diesen Clip nicht übernommen.','error'],
  failed:['Einreichung fehlgeschlagen','Bitte reiche den Clip erneut ein.','error']
};
const say=(text,tone='')=>{status.textContent=text;status.dataset.tone=tone;};
function pending(){
  let list=[];
  try{const v=JSON.parse(store.get(pendingKey)||'[]');if(Array.isArray(v))list=v.filter(uuid);}catch{}
  const legacy=store.get(legacyKey);
  if(uuid(legacy)&&!list.includes(legacy))list.push(legacy);
  return list.slice(-10);
}
function setPending(list){store.set(pendingKey,list.length?JSON.stringify(list):null);store.set(legacyKey,null);}
const track=op=>setPending([...pending().filter(id=>id!==op),op]);
const untrack=op=>setPending(pending().filter(id=>id!==op));
function freshOperation(){const id=crypto.randomUUID();form.elements.operation.value=id;store.set(draftKey,id);return id;}
function draftOperation(){const id=store.get(draftKey);if(uuid(id)){form.elements.operation.value=id;return id;}return freshOperation();}
function saveFields(){store.set(fieldsKey,JSON.stringify({name:form.elements.credit_name.value,platform:form.elements.credit_platform.value,optOut:form.elements.credit_opt_out.checked,kind:form.elements.kind.value,url:form.elements.url.value}));}
function restoreFields(){
  let v=null;try{v=JSON.parse(store.get(fieldsKey)||'null');}catch{}
  if(!v||typeof v!=='object')return;
  if(typeof v.name==='string')form.elements.credit_name.value=v.name.slice(0,100);
  if(typeof v.platform==='string')form.elements.credit_platform.value=v.platform.slice(0,32);
  form.elements.credit_opt_out.checked=v.optOut===true;
  if([...form.elements.kind.options].some(o=>o.value===v.kind))form.elements.kind.value=v.kind;
  if(typeof v.url==='string')form.elements.url.value=v.url.slice(0,2048);
}
function setBar(ratio){const r=Math.max(0,Math.min(1,ratio));bar.style.transform='scaleX('+r+')';bar.parentElement.setAttribute('aria-valuenow',String(Math.floor(r*100)));}
function showProgress(n,total,label){progress.hidden=false;setBar(total>0?n/total:0);el('progress-label').textContent=label;}
function hideProgress(){progress.hidden=true;setBar(0);el('progress-label').textContent='';}
function setBusy(value){busy=value;for(const e of form.elements)e.disabled=value;el('fresh').disabled=value;send.textContent=value?'Wird eingereicht …':'Einreichen';}
function credit(){const off=form.elements.credit_opt_out.checked;el('credit-fields').hidden=off;for(const name of ['credit_name','credit_platform']){const input=form.elements[name];input.required=!off;input.disabled=off||busy;}}
function kind(){const file=form.elements.kind.value==='file';el('file-fields').hidden=!file;el('link-fields').hidden=file;form.elements.file.required=file;form.elements.url.required=!file;credit();}
function stopWatch(){clearTimeout(timer);timer=null;watch=null;gen++;}
function showForm(resume=false){stopWatch();result.hidden=true;form.hidden=false;el('resume-note').hidden=!resume;say('');kind();}
function showResult(key,text){
  const [title,fallback,tone]=views[key];
  el('result-title').textContent=title;el('result-text').textContent=text||fallback;
  result.dataset.tone=tone;result.hidden=false;form.hidden=true;say('');
}
function complete(op){
  let p=completing.get(op);
  if(!p){p=(async()=>{await client.ensureSession();return client.request(base+'/'+op+'/complete',{method:'POST'});})().finally(()=>completing.delete(op));completing.set(op,p);}
  return p;
}
async function advance(op,raw){
  let s=validateStatus(raw,op),step=nextAction(s.phase);
  if(step==='import'&&!triggered.has(op)){s=validateStatus(await complete(op),op);triggered.add(op);step=nextAction(s.phase);}
  if(step==='complete'){s=validateStatus(await complete(op),op);step=nextAction(s.phase);}
  return {s,step};
}
function schedule(op,ms){
  clearTimeout(timer);timer=null;watch={op,ms};
  if(document.visibilityState==='visible')timer=setTimeout(()=>void refresh(op,ms),ms);
}
async function refresh(op,ms){
  timer=null;
  if(inflight===gen)return;
  const g=gen;
  inflight=g;
  try{const {s,step}=await advance(op,await client.request(base+'/'+op));if(g===gen)present(op,s,step,{delay:Math.min(Math.round(ms*1.5),20000)});}
  catch(e){
    if(g!==gen)return;
    if(e?.status===401){stopWatch();say('Deine Anmeldung ist abgelaufen. Bitte lade die Seite neu.','error');return;}
    if(definiteRejection(e)){untrack(op);showForm();say(errorText(e),'error');return;}
    schedule(op,Math.min(ms*2,60000));
  }
  finally{if(inflight===g)inflight=null;}
}
const lines={wait:'Dein letzter Clip liegt gerade bei der Redaktion.',accepted:'Dein letzter Clip ist eingereicht.',rejected:'Dein letzter Clip wurde nicht übernommen.',failed:'Dein letzter Clip konnte nicht eingereicht werden.'};
function present(op,s,step,{delay=3000,quiet=false}={}){
  if(step==='resume'){track(op);form.elements.operation.value=op;store.set(draftKey,op);restoreFields();showForm(true);return;}
  if(form.elements.operation.value===op)freshOperation();
  if(step==='import'){track(op);showResult('import');schedule(op,delay);return;}
  if(step==='complete')step='wait';
  if(step==='wait')track(op);else untrack(op);
  const key=step==='wait'?'wait':s.phase==='failed'?'failed':s.phase==='accepted'?'accepted':'rejected';
  const text=key==='failed'&&s.reasonCode?reasons[s.reasonCode]??'':'';
  if(quiet){showForm();say(lines[key]+(text?' '+text:''),views[key][2]);return;}
  if(step==='wait')schedule(op,60000);else stopWatch();
  showResult(key,text);
}
async function lookup(op){
  try{return {op,next:await advance(op,await client.request(base+'/'+op))};}
  catch(e){if(definiteRejection(e)&&e.status!==401)untrack(op);return {op,next:null};}
}
async function resumeOpen(){
  const ops=pending().reverse();
  if(!ops.length)return;
  const found=(await Promise.all(ops.map(lookup))).filter(r=>r.next);
  const free=!touched&&!busy;
  let shown=false;
  for(const {op,next} of found){
    if(!shown&&free){present(op,next.s,next.step,{quiet:next.step!=='resume'&&next.step!=='import'});shown=true;}
    else if(next.step==='done')untrack(op);
  }
}
function submitError(e){
  if(e?.status===409)return 'Die Bedingungen oder der Upload haben sich geändert. Bitte lade die Seite neu und versuche es noch einmal.';
  if(e?.status===503&&e.code==='media_busy')return 'Die Medienverarbeitung ist gerade ausgelastet. Versuche es in ein paar Minuten noch einmal.';
  if(definiteRejection(e))return errorText(e);
  return 'Die Verbindung ist abgebrochen. Tippe noch einmal auf Einreichen.';
}
form.elements.kind.addEventListener('change',kind);
form.addEventListener('input',()=>{touched=true;});
form.elements.credit_opt_out.addEventListener('change',credit);
async function boot(){
  try{
    await client.session();
    cfg=await client.request('/community-clips/submit/api/config');
    if(!cfg || !licenseMatches(cfg.license_version) || !Number.isSafeInteger(cfg.policy_revision) || cfg.policy_revision<=0 || !/^[0-9a-f]{64}$/.test(cfg.wording_hash) || !Array.isArray(cfg.providers))throw new ApiError(503);
    const url=new URL(cfg.license_url);
    if(url.protocol!=='https:'||url.username||url.password)throw new ApiError(503);
    el('license').href=url.href;
    const source=form.elements.kind;
    source.replaceChildren();
    if(cfg.file_upload===true){decimal(cfg.max_upload_bytes);source.add(new Option('Videodatei hochladen','file'));}
    for(const [id,label] of [['twitch','Twitch-Clip'],['youtube','YouTube-Link'],['medal','Medal-Link']]){
      if(cfg.providers.includes(id))source.add(new Option(label,id));
    }
    if(!source.options.length){say('Einreichungen sind noch nicht freigegeben.');return;}
    draftOperation();
    showForm();
    void resumeOpen();
  }catch(e){form.hidden=true;result.hidden=true;say(errorText(e),'error');}
}
form.addEventListener('submit',async event=>{
  event.preventDefault();touched=true;if(busy||!cfg)return;
  if(!form.reportValidity())return;
  const op=form.elements.operation.value;
  if(!uuid(op))return;
  const data=new FormData(form),file=form.elements.file.files[0],selected=String(data.get('kind'));
  let created=false,uploaded=false;
  setBusy(true);say('');
  try{
    let source;
    if(selected==='file'){
      if(!file||file.size<=0||file.size>decimal(cfg.max_upload_bytes))throw new ApiError(413);
      showProgress(0,1,'Datei wird vorbereitet …');
      source={kind:'file',filename:file.name,size_bytes:String(file.size),sha256:await fileDigest(file)};
    }else{
      if(!cfg.providers.includes(selected))throw new ApiError(403);
      source={kind:'link',provider:selected,url:String(data.get('url'))};
    }
    const input={operation_id:op,license_version:cfg.license_version,policy_revision:cfg.policy_revision,wording_hash:cfg.wording_hash,...attestationFields(data.has('attestation')),...creditFields({optOut:form.elements.credit_opt_out.checked,name:form.elements.credit_name.value,platform:form.elements.credit_platform.value}),source};
    saveFields();
    await client.ensureSession();track(op);
    let raw=await client.request(base,{method:'POST',body:input});
    created=true;
    if(source.kind==='file'&&validateStatus(raw,op).phase==='uploading'){
      showProgress(0,file.size,'Upload 0 %');
      raw=await transfer(client,op,file,raw,(n,total)=>showProgress(n,total,'Upload '+Math.floor(n*100/total)+' %'));
      uploaded=true;
    }
    if(source.kind==='link')showProgress(0,1,'Clip wird angefragt …');
    const {s,step}=await advance(op,raw);
    hideProgress();present(op,s,step);
  }catch(e){
    hideProgress();
    if(!created&&definiteRejection(e)&&e.status!==409)untrack(op);
    el('resume-note').hidden=!(created&&selected==='file'&&!uploaded);
    say(submitError(e),'error');
  }finally{setBusy(false);kind();}
});
el('fresh').addEventListener('click',()=>{
  if(busy)return;
  touched=true;
  untrack(form.elements.operation.value);store.set(fieldsKey,null);
  form.reset();freshOperation();showForm();
});
el('again').addEventListener('click',()=>{
  form.reset();store.set(fieldsKey,null);draftOperation();hideProgress();showForm();
  form.elements.credit_name.focus();
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){clearTimeout(timer);timer=null;return;}
  if(watch&&!timer&&inflight!==gen){const {op,ms}=watch;timer=setTimeout(()=>void refresh(op,ms),0);}
});
window.addEventListener('pagehide',()=>{client.csrf=null;clearTimeout(timer);timer=null;});
window.addEventListener('pageshow',e=>{if(!e.persisted)return;if(cfg)void client.session().catch(err=>say(errorText(err),'error'));else void boot();});
void boot();
