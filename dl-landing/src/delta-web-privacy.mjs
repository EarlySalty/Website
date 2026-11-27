import {Client,uuid,errorText,ApiError} from './delta-web-client.mjs';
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
  for(const [key,label] of [['erase_status','Löschung'],['dm_status','DM-Einwilligung'],['reimport_status','Reimport']])if(typeof v[key]==='string')root.append(node('p',label+': '+(states[v[key]]||'Unbekannt')));
  for(const [action,label] of [['dm_opt_out','Bot-DMs global abbestellen'],['dm_opt_in','Bot-DMs global ausdrücklich erlauben'],['erase','Löschung beantragen']])if(allowed.has(action)&&(action!=='dm_opt_in'||uuid(v.dm_consent_generation)))root.append(button(label,action==='dm_opt_out'?{action}:action==='dm_opt_in'?{action,confirmed:true,generation:v.dm_consent_generation}:{action,confirmed:true}));
  // The canonical privacy authority must explicitly advertise a distinct
  // current reimport generation. Never infer it from DM, membership, or grant.
  if(allowed.has('reimport_consent')&&uuid(v.reimport_consent_generation)){
    root.append(node('p','Diese Einwilligung gilt nur für zukünftige neue Einreichungen nach erneuter Rechteprüfung. Gelöschte Medien, alte Aufträge und widerrufene Einwilligungen werden nicht reaktiviert. Sie erlaubt keine Bot-DMs.'));
    root.append(button('Ausschließlich zukünftigen Reimport ausdrücklich erlauben',{action:'reimport_consent',confirmed:true,generation:v.reimport_consent_generation,prospective_only:true}));
  }
  if(Array.isArray(v.grants)){root.append(node('h2','Einwilligungen'));for(const g of v.grants)if(uuid(g.grant_id)){const row=node('p',(states[g.status]||'Unbekannt')+' · '+(typeof g.mode==='string'?g.mode:''));if(allowed.has('revoke')&&g.status==='active')row.append(button('Widerrufen',{action:'revoke',grant_id:g.grant_id}));root.append(row);}}
  if(Array.isArray(v.clips)){root.append(node('h2','Eigene Clips'));for(const c of v.clips)if(uuid(c.clip_id)&&Number.isSafeInteger(c.revision)&&c.revision>=0){const row=node('p',typeof c.title==='string'?c.title:'Clip');if(allowed.has('withdraw'))row.append(button('Zurückziehen',{action:'withdraw',clip_id:c.clip_id,revision:c.revision}));root.append(row);}}
  if(allowed.has('consent')&&typeof v.license_version==='string'&&typeof v.license_url==='string'&&Number.isSafeInteger(v.policy_revision)&&v.policy_revision>0&&/^[0-9a-f]{64}$/.test(v.wording_hash)){
    const u=new URL(v.license_url,location.origin);if(u.origin!==location.origin||u.protocol!==location.protocol)throw new ApiError(503);
    const form=document.createElement('form'), link=node('a','Aktuelle Lizenzbedingungen');link.href=u.href;form.append(link);
    for(const [name,label] of [['age_18','Ich bin mindestens 18 Jahre alt.'],['rights_confirmed','Ich bestätige meine Rechte und die Lizenzbedingungen.'],['third_party_rights','Ich habe die erforderlichen Drittrechte.'],['music_cleared','Die Musikrechte sind geklärt.'],['scope_confirmed','Ich bestätige Bearbeitung, Zusammenstellung, Veröffentlichung, Monetarisierung und Namensnennung im Umfang der aktuellen Lizenzbedingungen.']]){const l=node('label',label),c=document.createElement('input');c.type='checkbox';c.required=true;c.name=name;l.prepend(c);form.append(l);}
    const mode=document.createElement('select');mode.name='mode';for(const value of ['manual','auto']){const opt=node('option',value==='manual'?'Manuell':'Automatisch');opt.value=value;mode.append(opt);}form.append(mode,node('button','Einwilligung erteilen'));
    form.addEventListener('submit',e=>{e.preventDefault();if(busy||pending)return;const d=new FormData(form);void send({action:'consent',license_version:v.license_version,policy_revision:v.policy_revision,wording_hash:v.wording_hash,music_cleared:d.has('music_cleared'),scope_confirmed:d.has('scope_confirmed'),age_18:d.has('age_18'),rights_confirmed:d.has('rights_confirmed'),third_party_rights:d.has('third_party_rights'),mode:d.get('mode')});});root.append(form);
  }
  root.hidden=false;
}
async function refresh(){if(busy)return;busy=true;root.hidden=true;try{await client.session();render(await client.request('/community-clips/self/privacy/api/status'));msg('Status vom Server geladen.');}catch(e){root.replaceChildren();msg(errorText(e));}finally{busy=false;}}
async function send(cmd){
  if(busy)return;if(!pending)pending={operation_id:crypto.randomUUID(),command:cmd};busy=true;root.hidden=true;
  try{await client.request('/community-clips/self/privacy/api/commands',{method:'POST',body:pending});pending=null;msg('Anfrage bestätigt; Abschluss nur laut Löschstatus.');}
  catch(e){msg(errorText(e)+' Keine automatische Wiederholung.');const retry=node('button','Denselben Vorgang erneut prüfen');retry.type='button';retry.onclick=()=>void send(cmd);root.replaceChildren(retry);root.hidden=false;}
  finally{busy=false;}if(!pending)await refresh();
}
el('refresh').onclick=()=>{if(pending){msg('Bitte zuerst den unklaren Vorgang prüfen.');return;}void refresh();};window.addEventListener('pagehide',()=>{client.csrf=null;root.replaceChildren();});void refresh();