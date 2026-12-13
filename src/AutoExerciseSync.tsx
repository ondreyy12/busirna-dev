import {rememberCloudSnapshot,pendingRenames,finishRename,queueExerciseDelete,type RenameOperation,type DeleteOperation} from './ExerciseOutbox';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putExercise} from './db';
import {userStorageKey} from './userDb';
import type {Exercise} from './types';

type CloudRow={id:string;user_id:string;name:string;muscle_group:string;custom:boolean;revision:number;updated_at:string;deleted_at:string|null};
type Conflict={local:Exercise;cloud:CloudRow};
const hiddenKey=()=>userStorageKey('busirna-hidden-exercises');
export function hiddenExerciseIds():string[]{try{return JSON.parse(localStorage.getItem(hiddenKey())||'[]') as string[]}catch{return []}}
function markHidden(id:string){const ids=new Set(hiddenExerciseIds());ids.add(id);localStorage.setItem(hiddenKey(),JSON.stringify([...ids]))}

export default function AutoExerciseSync({onImported,onHidden,visible}:{onImported:(items:Exercise[])=>void;onHidden:(ids:string[])=>void;visible:boolean}){
 const [status,setStatus]=useState('Čeká na synchronizaci');const [conflicts,setConflicts]=useState<Conflict[]>([]);
 const [deletable,setDeletable]=useState<CloudRow[]>([]);const [busy,setBusy]=useState(false);
 const imported=useRef(onImported);imported.current=onImported;const hidden=useRef(onHidden);hidden.current=onHidden;
 const running=useRef(false);const alive=useRef(true);
 async function currentUser(){const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!data.user)throw Error('Přihlášení vypršelo');return data.user.id}
 async function cloudRows(uid:string){const all:CloudRow[]=[];for(let from=0;;from+=500){const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom,revision,updated_at,deleted_at').eq('user_id',uid).eq('custom',true).order('id').range(from,from+499);if(error)throw error;all.push(...(data||[]) as CloudRow[]);if(!data||data.length<500)break}return all}
 const same=(l:Exercise,c:CloudRow)=>l.name===c.name&&l.muscleGroup===c.muscle_group&&l.custom===c.custom;
 async function sync(){
  if(running.current||!navigator.onLine)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await currentUser();const local=(await loadAll()).exercises.filter(e=>e.custom);const cloud=await cloudRows(uid);
   if(await currentUser()!==uid)throw Error('Účet se změnil');
   const deleted=cloud.filter(c=>c.deleted_at);for(const d of deleted)markHidden(d.id);
   const queued=await pendingRenames();const queuedIds=new Set(queued.map(x=>x.exerciseId));
   for(const c of cloud){if(!queuedIds.has(c.id))await rememberCloudSnapshot({id:c.id,revision:c.revision,name:c.name,muscleGroup:c.muscle_group,deleted:!!c.deleted_at})}
   const hiddenIds=new Set(hiddenExerciseIds());if(alive.current){hidden.current([...hiddenIds]);setDeletable(cloud.filter(c=>!c.deleted_at))}
   const byCloud=new Map(cloud.map(c=>[c.id,c]));const byLocal=new Map(local.map(l=>[l.id,l]));
   // Offline delete is replayed only if cloud revision still matches the known baseline.
   for(const op of queued.filter((x):x is DeleteOperation=>x.kind==='delete')){
    const remote=byCloud.get(op.exerciseId);
    if(!remote){if(alive.current)setStatus('⚠️ Offline skrytí čeká: cvik není v cloudu.');continue}
    if(remote.deleted_at){await finishRename(op.id);markHidden(op.exerciseId);continue}
    if(op.baseRevision===null||remote.revision!==op.baseRevision){
      if(alive.current)setStatus(`⚠️ Konflikt mazání ${remote.name}: cloud se mezitím změnil. Záznam nebyl přepsán.`);
      continue;
    }
    const {data,error}=await supabase.from('exercises').update({deleted_at:new Date().toISOString()})
      .eq('user_id',uid).eq('id',op.exerciseId).eq('revision',op.baseRevision).is('deleted_at',null).select('id');
    if(error)throw error;
    if(data?.length!==1){if(alive.current)setStatus('⚠️ Konflikt při odesílání odstranění; opakuj kontrolu.');continue}
    await finishRename(op.id);markHidden(op.exerciseId);remote.deleted_at=new Date().toISOString();
   }
   if(alive.current)hidden.current(hiddenExerciseIds());
   // Zpracuj cekajici prejmenovani pouze proti revizi, kterou zarizeni znalo.
   for(const op of queued.filter((x):x is RenameOperation=>x.kind==='rename')){
    const remote=byCloud.get(op.exerciseId);
    if(!remote){continue} // novy lokalni cvik se nahraje standardni synchronizaci
    if(remote.deleted_at){if(alive.current)setStatus(`⚠️ Cvik ${op.name} byl v cloudu smazán; lokální změna čeká.`);return}
    if(remote.name===op.name&&remote.muscle_group===op.muscleGroup){await finishRename(op.id);await rememberCloudSnapshot({id:remote.id,revision:remote.revision,name:remote.name,muscleGroup:remote.muscle_group,deleted:false});continue}
    if(op.baseRevision===null||op.baseRevision!==remote.revision){
      if(alive.current)setStatus(`⚠️ Offline přejmenování ${op.name} vyžaduje ruční vyřešení konfliktu. Nic nebylo přepsáno.`);
      continue;
    }
    const {data,error}=await supabase.from('exercises').update({name:op.name,muscle_group:op.muscleGroup}).eq('user_id',uid).eq('id',op.exerciseId).eq('revision',op.baseRevision).is('deleted_at',null).select('id,revision');
    if(error)throw error;
    if(data?.length!==1){if(alive.current)setStatus('⚠️ Cloudová revize se mezitím změnila. Konflikt vyžaduje ruční řešení.');continue}
    await finishRename(op.id);
    await rememberCloudSnapshot({id:op.exerciseId,revision:data[0].revision,name:op.name,muscleGroup:op.muscleGroup,deleted:false});
    remote.name=op.name;remote.muscle_group=op.muscleGroup;remote.revision=data[0].revision;
   }
   const mismatches=local.flatMap(l=>{const c=byCloud.get(l.id);return c&&!c.deleted_at&&!hiddenIds.has(l.id)&&!same(l,c)?[{local:l,cloud:c}]:[]});
   if(mismatches.length){if(alive.current){setConflicts(mismatches);setStatus(`⚠️ ${mismatches.length} konfliktů. Vyber, kterou verzi zachovat.`)}return}
   if(alive.current)setConflicts([]);
   const upload=local.filter(l=>!hiddenIds.has(l.id)&&!byCloud.has(l.id));
   const download=cloud.filter(c=>!c.deleted_at&&!hiddenIds.has(c.id)&&!byLocal.has(c.id)).map(c=>({id:c.id,name:c.name,muscleGroup:c.muscle_group,custom:true} as Exercise));
   for(let i=0;i<upload.length;i+=100){const rows=upload.slice(i,i+100).map(l=>({id:l.id,user_id:uid,name:l.name,muscle_group:l.muscleGroup,custom:true}));const {error}=await supabase.from('exercises').upsert(rows,{onConflict:'user_id,id',ignoreDuplicates:true});if(error)throw error;for(const row of rows)await finishRename(row.id)}
   if(await currentUser()!==uid)throw Error('Účet se změnil');
   for(const e of download)await putExercise(e);
   if(alive.current){if(download.length)imported.current(download);setStatus(`✓ Synchronizováno: odesláno ${upload.length}, staženo ${download.length}, skryto ${deleted.length} smazaných.`)}
  }catch(e){if(alive.current)setStatus(`Synchronizace selhala: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 async function resolve(item:Conflict,choice:'local'|'cloud'){
  if(running.current)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await currentUser();const local=(await loadAll()).exercises.find(x=>x.id===item.local.id);
   if(!local||!same(local,{...item.cloud,name:item.local.name,muscle_group:item.local.muscleGroup,custom:item.local.custom}))throw Error('Lokální záznam se změnil, opakuj synchronizaci.');
   if(choice==='local'){
    const {data,error}=await supabase.from('exercises').update({name:item.local.name,muscle_group:item.local.muscleGroup}).eq('user_id',uid).eq('id',item.cloud.id).eq('revision',item.cloud.revision).is('deleted_at',null).select('id');
    if(error)throw error;if(data?.length!==1)throw Error('Cloudová revize se změnila; nic nebylo přepsáno.');
   }else{
    const {data,error}=await supabase.from('exercises').select('id,name,muscle_group,custom,revision,deleted_at').eq('user_id',uid).eq('id',item.cloud.id).limit(1);if(error)throw error;
    const c=data?.[0];if(!c||c.deleted_at||c.revision!==item.cloud.revision)throw Error('Cloudová revize se změnila; nic nebylo přepsáno.');
    if(await currentUser()!==uid)throw Error('Účet se změnil');
    const updated:Exercise={id:item.local.id,name:c.name,muscleGroup:c.muscle_group,custom:c.custom};await putExercise(updated);if(alive.current)imported.current([updated]);
   }
   await finishRename(item.local.id);
   if(alive.current){setConflicts(old=>old.filter(x=>x.local.id!==item.local.id));setStatus('✓ Konflikt vyřešen. Další synchronizace ověří shodu.')}
  }catch(e){if(alive.current)setStatus(`Konflikt nevyřešen: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 async function remove(c:CloudRow){
  if(running.current||!confirm(`Skrýt vlastní cvik „${c.name}“? Offline se změna odešle po připojení. Historie zůstane.`))return;
  if(!navigator.onLine){
   try{await queueExerciseDelete(c.id);markHidden(c.id);hidden.current(hiddenExerciseIds());setStatus(`✓ Cvik ${c.name} skryt offline, čeká na odeslání.`)}catch(e){setStatus(`Chyba offline uložení: ${String(e)}`)}return;
  }
  running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await currentUser();const {data,error}=await supabase.from('exercises').update({deleted_at:new Date().toISOString()}).eq('user_id',uid).eq('id',c.id).eq('revision',c.revision).is('deleted_at',null).select('id');
   if(error)throw error;if(data?.length!==1)throw Error('Záznam se změnil na jiném zařízení; nejprve synchronizuj znovu.');
   if(await currentUser()!==uid)throw Error('Účet se změnil');
   markHidden(c.id);if(alive.current){hidden.current(hiddenExerciseIds());setDeletable(old=>old.filter(x=>x.id!==c.id));setStatus(`✓ Cvik ${c.name} označen jako smazaný. Historie zůstala zachována.`)}
  }catch(e){if(alive.current)setStatus(`Mazání selhalo: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;const timer=window.setInterval(()=>void sync(),30000);const online=()=>void sync();window.addEventListener('online',online);window.addEventListener('focus',online);void sync();return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('online',online);window.removeEventListener('focus',online)}},[]);
 if(!visible)return null;
 return <section className="card"><h2>☁️ Synchronizace cviků DEV</h2><p className="muted">Nové cviky se synchronizují automaticky. Rozdílné verze vyžadují výběr. Mazání je možné i offline, pokud byl cvik již načten ze cloudu. Čekající odstranění se ověřuje proti cloudové revizi.</p><p role="status">{busy?'Probíhá operace…':status}</p>{conflicts.map(c=><div key={c.local.id} className="card"><b>⚠️ {c.local.name}</b><p>📱 {c.local.name} ({c.local.muscleGroup})</p><p>☁️ {c.cloud.name} ({c.cloud.muscle_group}) · revize {c.cloud.revision}</p><button className="outline" disabled={busy} onClick={()=>void resolve(c,'local')}>Použít lokální</button><button className="outline" disabled={busy} onClick={()=>void resolve(c,'cloud')}>Použít cloudovou</button><button className="textbutton" onClick={()=>setConflicts(old=>old.filter(x=>x.local.id!==c.local.id))}>Později</button></div>)}<button className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button><details><summary>🗑 Skrýt vlastní cvik (cloud)</summary><p className="muted">Zobrazují se již načtené cloudové vlastní cviky. Po potvrzení se označí jako smazané i pro další zařízení. Není to fyzické smazání z databáze.</p>{deletable.map(c=><div key={c.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,margin:'8px 0'}}><span>{c.name}</span><button className="danger" disabled={busy} onClick={()=>void remove(c)}>Skrýt</button></div>)}</details></section>;
}
