import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putExercise} from './db';
import {userStorageKey} from './userDb';
import {rememberCloudSnapshot,pendingRenames,finishRename,queueExerciseDelete,type DeleteOperation,type RenameOperation} from './ExerciseOutbox';
import type {Exercise} from './types';

type CloudRow={id:string;user_id:string;name:string;muscle_group:string;custom:boolean;revision:number;updated_at:string;deleted_at:string|null};
type Conflict={local:Exercise;cloud:CloudRow};
type DeleteConflict={op:DeleteOperation;cloud:CloudRow|null};
const hiddenKey=()=>userStorageKey('busirna-hidden-exercises');
export function hiddenExerciseIds():string[]{try{const x=JSON.parse(localStorage.getItem(hiddenKey())||'[]');return Array.isArray(x)?x.filter((v):v is string=>typeof v==='string'):[]}catch{return []}}
function markHidden(id:string){localStorage.setItem(hiddenKey(),JSON.stringify([...new Set([...hiddenExerciseIds(),id])]))}
function unhide(id:string){localStorage.setItem(hiddenKey(),JSON.stringify(hiddenExerciseIds().filter(x=>x!==id)))}
const same=(l:Exercise,c:CloudRow)=>l.name===c.name&&l.muscleGroup===c.muscle_group&&l.custom===c.custom;
export default function AutoExerciseSync({onImported,onHidden,visible}:{onImported:(items:Exercise[])=>void;onHidden:(ids:string[])=>void;visible:boolean}){
 const [status,setStatus]=useState('Čeká na synchronizaci');const [conflicts,setConflicts]=useState<Conflict[]>([]);
 const [deleteConflicts,setDeleteConflicts]=useState<DeleteConflict[]>([]);const [deletable,setDeletable]=useState<CloudRow[]>([]);const [busy,setBusy]=useState(false);
 const imported=useRef(onImported);imported.current=onImported;const hidden=useRef(onHidden);hidden.current=onHidden;
 const running=useRef(false);const alive=useRef(true);
 async function userId(){const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!data.user)throw Error('Přihlášení vypršelo');return data.user.id}
 async function cloudRows(uid:string){const all:CloudRow[]=[];for(let from=0;;from+=500){const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom,revision,updated_at,deleted_at').eq('user_id',uid).eq('custom',true).order('id').range(from,from+499);if(error)throw error;all.push(...(data||[]) as CloudRow[]);if(!data||data.length<500)break}return all}
 async function sync(){
  if(running.current||!navigator.onLine)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await userId();const local=(await loadAll()).exercises.filter(e=>e.custom);const cloud=await cloudRows(uid);
   if(await userId()!==uid)throw Error('Účet se změnil');
   const queued=await pendingRenames();const pendingIds=new Set(queued.map(q=>q.exerciseId));
   // Snapshot of pending operations MUST NOT be refreshed by a newer cloud revision.
   for(const c of cloud)if(!pendingIds.has(c.id))await rememberCloudSnapshot({id:c.id,revision:c.revision,name:c.name,muscleGroup:c.muscle_group,deleted:!!c.deleted_at});
   const byCloud=new Map(cloud.map(c=>[c.id,c]));const byLocal=new Map(local.map(l=>[l.id,l]));
   for(const c of cloud)if(c.deleted_at)markHidden(c.id);
   if(alive.current){hidden.current(hiddenExerciseIds());setDeletable(cloud.filter(c=>!c.deleted_at))}
   const waitingDeletes=queued.filter((q):q is DeleteOperation=>q.kind==='delete');
   // No automatic deletion, even if the revision matches: explicit user confirmation required.
   if(alive.current)setDeleteConflicts(waitingDeletes.map(op=>({op,cloud:byCloud.get(op.exerciseId)??null})));
   const pendingDeleteIds=new Set(waitingDeletes.map(q=>q.exerciseId));
   for(const op of queued.filter((q):q is RenameOperation=>q.kind==='rename')){
    const c=byCloud.get(op.exerciseId);if(!c||c.deleted_at)continue;
    if(c.name===op.name&&c.muscle_group===op.muscleGroup){await finishRename(op.id);continue}
    if(op.baseRevision===null||op.baseRevision!==c.revision)continue;
    const {data,error}=await supabase.from('exercises').update({name:op.name,muscle_group:op.muscleGroup}).eq('user_id',uid).eq('id',op.exerciseId).eq('revision',op.baseRevision).is('deleted_at',null).select('id,revision');
    if(error)throw error;if(data?.length===1){await finishRename(op.id);c.name=op.name;c.muscle_group=op.muscleGroup;c.revision=data[0].revision;await rememberCloudSnapshot({id:c.id,revision:c.revision,name:c.name,muscleGroup:c.muscle_group,deleted:false})}
   }
   const hiddenIds=new Set(hiddenExerciseIds());
   const mismatch=local.flatMap(l=>{const c=byCloud.get(l.id);return c&&!c.deleted_at&&!hiddenIds.has(l.id)&&!pendingDeleteIds.has(l.id)&&!same(l,c)?[{local:l,cloud:c}]:[]});
   if(alive.current)setConflicts(mismatch);
   const upload=local.filter(l=>!hiddenIds.has(l.id)&&!pendingDeleteIds.has(l.id)&&!byCloud.has(l.id));
   const download=cloud.filter(c=>!c.deleted_at&&!hiddenIds.has(c.id)&&!byLocal.has(c.id)).map(c=>({id:c.id,name:c.name,muscleGroup:c.muscle_group,custom:true} as Exercise));
   for(let i=0;i<upload.length;i+=100){const rows=upload.slice(i,i+100).map(l=>({id:l.id,user_id:uid,name:l.name,muscle_group:l.muscleGroup,custom:true}));const {error}=await supabase.from('exercises').upsert(rows,{onConflict:'user_id,id',ignoreDuplicates:true});if(error)throw error;for(const row of rows)await finishRename(row.id)}
   if(await userId()!==uid)throw Error('Účet se změnil');
   for(const e of download)await putExercise(e);
   if(alive.current){if(download.length)imported.current(download);setStatus(`✓ Načteno. Nové: ↑${upload.length}, ↓${download.length}. Čekající odstranění: ${waitingDeletes.length}. Konflikty: ${mismatch.length}.`)}
  }catch(e){if(alive.current)setStatus(`Synchronizace selhala: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 async function decideDelete(item:DeleteConflict,choice:'cloud'|'delete'){
  if(running.current)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await userId();const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom,revision,updated_at,deleted_at').eq('user_id',uid).eq('id',item.op.exerciseId).limit(1);if(error)throw error;
   const c=data?.[0] as CloudRow|undefined;
   const current=(await pendingRenames()).find(x=>x.id===item.op.id);
   if(!current||current.kind!=='delete'||current.createdAt!==item.op.createdAt)throw Error('Čekající požadavek se změnil. Synchronizuj znovu.');
   if(choice==='delete'){
    if(!c)throw Error('Cloudový cvik neexistuje. Rozhodni o zachování ručně.');
    if(!c.deleted_at){
     // Even an explicit confirmation must not overwrite a revision that changed after this dialog opened.
     if(!item.cloud||c.revision!==item.cloud.revision)throw Error('Cloud se mezitím změnil. Načti stav znovu a rozhodni znovu.');
     if(!confirm(`Opravdu odstranit cloudový cvik „${c.name}“ (revize ${c.revision})?`))return;
     const {data:updated,error:writeError}=await supabase.from('exercises').update({deleted_at:new Date().toISOString()}).eq('user_id',uid).eq('id',c.id).eq('revision',c.revision).is('deleted_at',null).select('id');
     if(writeError)throw writeError;if(updated?.length!==1)throw Error('Cloud se mezitím změnil. Nic nebylo odstraněno.');
    }
    markHidden(item.op.exerciseId);
   }else{
    if(!c||c.deleted_at)throw Error('Cvik je v cloudu smazaný; nelze jej automaticky obnovit.');
    if(!item.cloud||c.revision!==item.cloud.revision)throw Error('Cloud se mezitím změnil. Synchronizuj znovu.');
    // Restore cloud values locally, otherwise next sync would generate another rename conflict.
    if(await userId()!==uid)throw Error('Účet se změnil');
    const restored:Exercise={id:c.id,name:c.name,muscleGroup:c.muscle_group,custom:c.custom};
    await putExercise(restored);unhide(c.id);if(alive.current)imported.current([restored]);
   }
   await finishRename(item.op.id);
   if(alive.current){hidden.current(hiddenExerciseIds());setDeleteConflicts(old=>old.filter(x=>x.op.id!==item.op.id));setStatus(choice==='delete'?'✓ Odstranění potvrzeno.':'✓ Cloudová verze zachována.');}
  }catch(e){if(alive.current)setStatus(`Rozhodnutí selhalo: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 async function resolve(item:Conflict,choice:'local'|'cloud'){
  if(running.current)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const uid=await userId();const local=(await loadAll()).exercises.find(x=>x.id===item.local.id);
   if(!local||local.name!==item.local.name||local.muscleGroup!==item.local.muscleGroup)throw Error('Lokální cvik se změnil. Synchronizuj znovu.');
   const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom,revision,updated_at,deleted_at').eq('user_id',uid).eq('id',item.cloud.id).limit(1);if(error)throw error;
   const c=data?.[0] as CloudRow|undefined;if(!c||c.deleted_at||c.revision!==item.cloud.revision)throw Error('Cloudová revize se změnila. Synchronizuj znovu.');
   if(choice==='local'){
    const {data:updated,error:writeError}=await supabase.from('exercises').update({name:local.name,muscle_group:local.muscleGroup}).eq('user_id',uid).eq('id',c.id).eq('revision',c.revision).is('deleted_at',null).select('id');if(writeError)throw writeError;if(updated?.length!==1)throw Error('Cloud se změnil.');
   }else{
    if(await userId()!==uid)throw Error('Účet se změnil');
    const restored:Exercise={id:c.id,name:c.name,muscleGroup:c.muscle_group,custom:c.custom};await putExercise(restored);if(alive.current)imported.current([restored]);
   }
   await finishRename(item.local.id);if(alive.current){setConflicts(old=>old.filter(x=>x.local.id!==item.local.id));setStatus('✓ Konflikt vyřešen.');}
  }catch(e){if(alive.current)setStatus(`Konflikt nevyřešen: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 async function hideExercise(c:CloudRow){
  if(running.current||!confirm(`Skrýt cvik „${c.name}“? Požadavek bude čekat na tvé konečné rozhodnutí.`))return;
  try{await queueExerciseDelete(c.id);const op=(await pendingRenames()).find(x=>x.id===c.id);if(!op||op.kind!=='delete')throw Error('Požadavek nebyl uložen.');markHidden(c.id);if(alive.current){hidden.current(hiddenExerciseIds());setStatus('✓ Cvik skryt lokálně. Rozhodnutí o cloudovém odstranění čeká.');setDeleteConflicts(old=>[...old.filter(x=>x.op.id!==c.id),{op,cloud:c}])}}
  catch(e){if(alive.current)setStatus(`Skrytí selhalo: ${e instanceof Error?e.message:String(e)}`)}
 }
 useEffect(()=>{alive.current=true;const timer=window.setInterval(()=>void sync(),30000);const onReconnect=()=>void sync();window.addEventListener('online',onReconnect);window.addEventListener('focus',onReconnect);void sync();return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('online',onReconnect);window.removeEventListener('focus',onReconnect)}},[]);
 if(!visible)return null;
 return <section className="card"><h2>☁️ Synchronizace cviků DEV</h2><p className="muted">Odstranění se nikdy neposílá automaticky. Nejdřív vyber, zda cloudovou verzi zachovat nebo odstranění potvrdit.</p><p role="status">{busy?'Probíhá operace…':status}</p>
 {deleteConflicts.map(x=><div className="card" key={x.op.id}><b>⚠️ Čekající odstranění</b><p>Cloud: {x.cloud?.name||'Cvik nenalezen'} · revize {x.cloud?.revision??'neznámá'}</p><p>Původní revize při odstranění: {x.op.baseRevision??'neznámá'}{x.cloud&&x.op.baseRevision!==x.cloud.revision?' · Cloud byl mezitím změněn!':''}</p><button className="outline" disabled={busy} onClick={()=>void decideDelete(x,'cloud')}>Ponechat cloudovou</button><button className="danger" disabled={busy} onClick={()=>void decideDelete(x,'delete')}>Potvrdit odstranění</button><button className="textbutton" disabled={busy} onClick={()=>setStatus('Rozhodnutí odloženo; požadavek zůstává uložený.')}>Rozhodnout později</button></div>)}
 {conflicts.map(c=><div className="card" key={c.local.id}><b>⚠️ Konflikt názvu</b><p>📱 {c.local.name} · ☁️ {c.cloud.name}</p><button className="outline" disabled={busy} onClick={()=>void resolve(c,'local')}>Použít lokální</button><button className="outline" disabled={busy} onClick={()=>void resolve(c,'cloud')}>Použít cloudovou</button></div>)}
 <button className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button>
 <details><summary>🗑 Skrýt vlastní cvik</summary>{deletable.map(c=><div key={c.id} style={{display:'flex',gap:8,justifyContent:'space-between',alignItems:'center'}}><span>{c.name}</span><button className="danger" disabled={busy} onClick={()=>void hideExercise(c)}>Skrýt</button></div>)}</details></section>;
}
