import {Client,uuid,errorText,ApiError,reimportCommand,definiteRejection,licenseMatches} from './delta-web-client.mjs';
const client=new Client(), el=id=>document.getElementById(id), root=el('controls');
let busy=false,pending=null,view=null;
const msg=s=>{el('status').textContent=s;};
function node(tag,label){const e=document.createElement(tag);e.textContent=label;return e;}
function button(label,cmd){const b=node('button',label);b.type='button';b.addEventListener('click',()=>{if(!busy&&!pending&&confirm(label+'?'))void send(cmd);});return b;}
function render(v){
  if(!v||!Array.isArray(v.allowed_actions))throw new ApiError(503);
  view=v;root.replaceChildren();const allowed=new Set(v.allowed_actions);
  root.append(node('h2','Aktueller Status'));
  const states={pending:'Ausstehend',processing:'In Bearbeitung',completed:'Abgeschlossen',failed:'Fehlgeschlagen',none:'Kein Vorgang',active:'Aktiv',revoked:'Widerrufen',blocked:'Gesperrt',enabled:'Aktiviert',disabled:'Deaktiviert'};
  for(const [key,label] of [['erase_status','Löschung'],['dm_status','Bot-Nachrichten'],['reimport_status','Neue Datei-Einreichungen']])if(typeof v[key]==='string')root.append(node('p',label+': '+(states[v[key]]||'Unbekannt')));
  for(const [action,label] of [['dm_opt_out','Bot-DMs global abbestellen'],['dm_opt_in','Bot-DMs global ausdrücklich erlauben'],['erase','Löschung beantragen']])if(allowed.has(action)&&(action!=='dm_opt_in'||uuid(v.dm_consent_generation)))root.append(button(label,action==='dm_opt_out'?{action}:action==='dm_opt_in'?{action,confirmed:true,generation:v.dm_consent_generation}:{action,confirmed:true}));
  const reimport=reimportCommand(v);
  if(reimport){
    root.append(node('p','Diese Einwilligung erlaubt ausschließlich zukünftige neue Datei-Einreichungen mit erneuter Rechteprüfung. Gelöschte Medien, alte Aufträge und widerrufene Rechte werden nicht reaktiviert. Sie erlaubt weder automatische Importe noch Bot-DMs.'));
    root.append(node('p','Einwilligungsrevision '+reimport.offer.policy_revision+' · Lizenz '+reimport.offer.license_version+' · Lizenzrevision '+reimport.offer.license_policy_revision));
    root.append(button('Ausschließlich zukünftige Datei-Einreichungen ausdrücklich erlauben',reimport));
  }
  if(v.reimport_ready===true){const link=node('a','Neue Datei einreichen');link.href='/community-clips/submit/';root.append(link);}
  if(allowed.has('reimport_revoke')&&uuid(v.reimport_generation))root.append(button('Einwilligung für zukünftige Datei-Einreichungen widerrufen',{action:'reimport_revoke',confirmed:true,generation:v.reimport_generation}));
  if(Array.isArray(v.grants)){root.append(node('h2','Zustimmungen'));for(const g of v.grants)if(uuid(g.grant_id)){const row=node('p',(states[g.status]||'Unbekannt')+({manual:' · Freigabe für einzelne Clips',auto:' · Automatische Freigabe'}[g.mode]||''));if(allowed.has('revoke')&&g.status==='active')row.append(button('Zustimmung widerrufen',{action:'revoke',grant_id:g.grant_id}));root.append(row);}}
  if(Array.isArray(v.clips)){root.append(node('h2','Eigene Clips'));if(!v.clips.length)root.append(node('p','Noch keine Clips.'));for(const c of v.clips)if(uuid(c.clip_id)&&Number.isSafeInteger(c.revision)&&c.revision>=0){const row=node('p',typeof c.title==='string'?c.title:'Clip');if(allowed.has('withdraw'))row.append(button('Zurückziehen',{action:'withdraw',clip_id:c.clip_id,revision:c.revision}));root.append(row);}}
  if(allowed.has('consent'))consentForm(v);
  root.hidden=false;
}
function consentLink(v){try{const u=new URL(v.license_url,location.origin);return u.origin===location.origin&&u.protocol===location.protocol?u:null;}catch{return null;}}
function consentForm(v){
  if(!licenseMatches(v.license_version)){root.append(node('p','Die Zustimmung ist gerade nicht möglich, weil sich die Nutzungsfreigabe geändert hat. Bitte lade die Seite später neu.'));return;}
  if(typeof v.license_url!=='string'||!Number.isSafeInteger(v.policy_revision)||v.policy_revision<=0||!/^[0-9a-f]{64}$/.test(v.wording_hash))return;
  const u=consentLink(v);
  if(!u){root.append(node('p','Die Zustimmung ist gerade nicht möglich, weil der Link zur Nutzungsfreigabe ungültig ist. Bitte lade die Seite später neu.'));return;}
  const form=document.createElement('form'), link=node('a','Nutzungsfreigabe (Version 1)');link.href=u.href;form.append(link);
  for(const [name,label] of [['age_18','Ich bin mindestens 18 Jahre alt.'],['rights_confirmed','Ich bestätige meine Rechte und die Lizenzbedingungen.'],['third_party_rights','Ich habe die erforderlichen Drittrechte.'],['music_cleared','Die Musikrechte sind geklärt.'],['scope_confirmed','Ich bestätige Bearbeitung, Zusammenstellung, Veröffentlichung, Monetarisierung und Namensnennung im Umfang der aktuellen Lizenzbedingungen.']]){const l=node('label',label),c=document.createElement('input');c.type='checkbox';c.required=true;c.name=name;l.prepend(c);form.append(l);}
  const mode=document.createElement('select');mode.name='mode';for(const value of ['manual','auto']){const opt=node('option',value==='manual'?'Manuell':'Automatisch');opt.value=value;mode.append(opt);}form.append(mode,node('button','Zustimmung erteilen'));
  form.addEventListener('submit',e=>{e.preventDefault();if(busy||pending)return;const d=new FormData(form);void send({action:'consent',license_version:v.license_version,policy_revision:v.policy_revision,wording_hash:v.wording_hash,music_cleared:d.has('music_cleared'),scope_confirmed:d.has('scope_confirmed'),age_18:d.has('age_18'),rights_confirmed:d.has('rights_confirmed'),third_party_rights:d.has('third_party_rights'),mode:d.get('mode')});});root.append(form);
}
function guest(){root.replaceChildren();const link=node('a','Mit Discord anmelden');link.href='/community-clips/login?next=privacy';link.className='ccs-btn ccs-btn--discord';root.append(link);root.hidden=false;el('refresh').hidden=true;msg('Melde dich an, um deine Freigaben, Clips und Anträge zu sehen.');}
async function refresh(note=null){if(busy)return;busy=true;root.hidden=true;try{await client.session();render(await client.request('/community-clips/self/privacy/api/status'));el('refresh').hidden=false;msg(note??'Stand aktualisiert.');}catch(e){if(e instanceof ApiError&&e.status===401&&!note){guest();return;}root.replaceChildren();msg(note&&note!==errorText(e)?note+' '+errorText(e):errorText(e));}finally{busy=false;}}
function showRetry(){const retry=node('button','Denselben Vorgang erneut prüfen');retry.type='button';retry.onclick=()=>{if(pending)void send(pending.command);};root.replaceChildren(retry);root.hidden=false;}
async function send(cmd){
  if(busy)return;const fresh=!pending;if(fresh)pending={operation_id:crypto.randomUUID(),command:cmd};busy=true;root.hidden=true;
  let sent=false,note=null;
  try{await client.ensureSession();sent=true;const result=await client.request('/community-clips/self/privacy/api/commands',{method:'POST',body:pending});pending=null;
    if(result?.reauthenticate===true){client.csrf=null;root.replaceChildren();const link=node('a','Erneut mit Discord anmelden');link.href='/community-clips/login?next=privacy';root.append(link);root.hidden=false;msg('Zustimmung widerrufen. Alte Einreichungsaufträge bleiben gesperrt.');return;}}
  catch(e){if(sent?definiteRejection(e):fresh){pending=null;note=errorText(e);}else{msg(errorText(e)+' Keine automatische Wiederholung.');showRetry();}}
  finally{busy=false;}if(!pending)await refresh(note);
}
el('refresh').onclick=()=>{if(pending){msg('Bitte zuerst den unklaren Vorgang prüfen.');return;}void refresh();};
window.addEventListener('pagehide',()=>{client.csrf=null;root.replaceChildren();});
window.addEventListener('pageshow',e=>{if(!e.persisted)return;if(pending){msg('Bitte zuerst den unklaren Vorgang prüfen.');showRetry();}else void refresh();});
void refresh();
