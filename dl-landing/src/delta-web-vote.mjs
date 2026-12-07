import {Client,ApiError,uuid,errorText,definiteRejection} from './delta-web-client.mjs';
const el=id=>document.getElementById(id), client=new Client();
let current=null,pending=null,busy=false;
const message=s=>{el('status').textContent=s;};
function clear(){current=null;el('choices').replaceChildren();el('tally').replaceChildren();el('window').textContent='';el('detail').hidden=true;}
function show(v){
  if(!uuid(v?.contest_id)||!Array.isArray(v.candidates)||!Number.isSafeInteger(v.revision)||!Number.isSafeInteger(v.max_choices)||v.max_choices<1)throw new ApiError(503);
  current=v;
  const mine=pending!==null&&pending.id===v.contest_id;
  const legend=document.createElement('legend');legend.textContent=v.max_choices===1?'Wähle deinen Favoriten':'Wähle bis zu '+v.max_choices+' Clips';
  el('choices').replaceChildren(legend);
  for(const c of v.candidates){
    if(!uuid(c.clip_id)||!Number.isSafeInteger(c.position)||c.position<1)throw new ApiError(503);
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='checkbox';input.name='choice';input.value=c.clip_id;input.disabled=v.open!==true||pending!==null;input.checked=mine&&pending.body.choices.includes(c.clip_id);
    label.append(input,document.createTextNode(' Clip #'+c.position));el('choices').append(label);
  }
  const date=x=>{const d=new Date(x);if(!Number.isFinite(d.getTime()))throw new ApiError(503);return d.toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'})+' Uhr';};
  el('window').textContent='Läuft vom '+date(v.opens_at)+' bis '+date(v.closes_at);
  el('cast').textContent=mine?'Dieselbe Stimme erneut prüfen':'Stimme verbindlich abgeben';
  el('cast').disabled=!mine&&v.open!==true;
  el('tally').replaceChildren();
  if(Array.isArray(v.result)){
    const title=document.createElement('h3');title.textContent='Bestätigtes Ergebnis';el('tally').append(title);
    const list=document.createElement('ol');
    for(const r of v.result){
      const li=document.createElement('li');const rank=document.createElement('b');rank.textContent=String(r.rank);li.append(rank,document.createTextNode('Clip #'+r.position+', '+r.votes+(r.votes===1?' Stimme':' Stimmen')));list.append(li);
    }el('tally').append(list);
  }
  el('detail').hidden=false;
  message(mine?'Deine Stimmabgabe ist noch ungeklärt. Bitte prüfe dieselbe Stimme erneut.':v.open===true?'Die Abstimmung ist geöffnet.':'Die Abstimmung ist geschlossen oder derzeit nicht verfügbar.');
}
async function load(id){
  if(!uuid(id)||busy)return;
  if(pending && pending.id!==id){message('Eine Stimmabgabe ist noch ungeklärt. Bitte prüfe diese zuerst.');return;}
  busy=true;clear();
  try{show(await client.request('/community-clips/vote/api/contests/'+id));}
  catch(e){message(errorText(e));}finally{busy=false;}
}
async function boot(){
  try{
    await client.session();const data=await client.request('/community-clips/vote/api/contests');
    if(!Array.isArray(data.items))throw new ApiError(503);
    el('contest-list').replaceChildren();
    for(const c of data.items){if(!uuid(c.contest_id))continue;const li=document.createElement('li'),b=document.createElement('button');b.type='button';b.textContent='Abstimmung bis '+new Date(c.closes_at).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'})+' Uhr';b.addEventListener('click',()=>void load(c.contest_id));li.append(b);el('contest-list').append(li);}
    el('contests').hidden=false;message(data.items.length?'Wähle eine Abstimmung.':'Derzeit keine verfügbaren Abstimmungen.');
    const params=new URLSearchParams(location.search), id=params.get('contest'), publication=params.get('publication');
    if(uuid(id))await load(id);
    else if(uuid(publication)){const match=data.items.find(c=>c.publication_id===publication&&uuid(c.contest_id));if(match)await load(match.contest_id);else message('Für dieses Video ist derzeit keine Abstimmung verfügbar.');}
  }catch(e){clear();message(errorText(e));}
}
el('ballot').addEventListener('submit',async ev=>{
  ev.preventDefault();if(busy||!current)return;
  const fresh=!pending;
  if(fresh){
    if(current.open!==true)return;
    const choices=[...new FormData(ev.currentTarget).getAll('choice')].sort();
    if(!choices.length||choices.length>current.max_choices){message('Bitte wähle die erlaubte Anzahl an Clips.');return;}
    if(!confirm('Stimme verbindlich abgeben?'))return;
    pending={id:current.contest_id,body:{operation_id:crypto.randomUUID(),revision:current.revision,choices}};
  }
  const id=pending.id;let sent=false,rejected=null;
  busy=true;el('cast').disabled=true;for(const input of el('choices').querySelectorAll('input'))input.disabled=true;
  try{
    await client.ensureSession();sent=true;
    const r=await client.request('/community-clips/vote/api/contests/'+id,{method:'POST',body:pending.body});
    if(r?.recorded!==true)throw new ApiError(503);
    pending=null;message('Stimme serverseitig bestätigt.');el('cast').textContent='Stimme abgegeben';
  }catch(e){
    if(sent?definiteRejection(e):fresh){pending=null;rejected=e;}
    else{message(errorText(e)+' Bei einer ungewissen Antwort nur dieselbe Stimme erneut prüfen.');el('cast').textContent='Dieselbe Stimme erneut prüfen';el('cast').disabled=false;}
  }
  finally{busy=false;}
  if(rejected){await load(id);message(errorText(rejected)+(fresh?' Die Stimme wurde nicht gezählt. Bitte wähle erneut.':' Bitte prüfe den aktuellen Stand der Abstimmung.'));}
});
window.addEventListener('pagehide',()=>{client.csrf=null;});
window.addEventListener('pageshow',e=>{if(e.persisted)void client.session().catch(err=>message(errorText(err)));});
void boot();
