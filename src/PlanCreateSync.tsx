import {completePlanSync,planPending,rememberPlanSnapshot,type PlanChange,type PlanSnapshot} from './PlanOutbox';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {getPlans,putPlan,type TrainingPlan} from './db';
import {getUserDB} from './userDb';
import {supabase} from './supabase';

type CloudPlan={id:string;name:string;deleted_at:string|null;revision:number};
type CloudExercise={plan_id:string;exercise_id:string;position:number};
type Props={onDownloaded:(plans:TrainingPlan[])=>void;onUpdated:(plans:TrainingPlan[])=>void;onRemoved:(ids:string[])=>void;ignoredIds:string[]};
const same=(a:TrainingPlan,b:TrainingPlan)=>a.name===b.name&&JSON.stringify(a.exerciseIds)===JSON.stringify(b.exerciseIds);

export default function PlanCreateSync({onDownloaded,onUpdated,onRemoved,ignoredIds}:Props){
 const [status,setStatus]=useState('Čeká na synchronizaci plánů.');
 const [busy,setBusy]=useState(false);
 const [online,setOnline]=useState(navigator.onLine);
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const running=useRef(false),alive=useRef(true);
 const callbacks=useRef({onDownloaded,onUpdated,onRemoved,ignoredIds});
 callbacks.current={onDownloaded,onUpdated,onRemoved,ignoredIds};
 async function sync(){
  if(running.current||!navigator.onLine)return;
  running.current=true;if(alive.current)setBusy(true);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError)throw authError;if(!user)throw Error('Přihlášení vypršelo.');
   const uid=user.id;
   const local=await getPlans();const remote:CloudPlan[]=[];
   for(let offset=0;;offset+=500){
    const {data,error}=await supabase.from('training_plans').select('id,name,deleted_at,revision').eq('user_id',uid).order('id').range(offset,offset+499);
    if(error)throw error;remote.push(...(data||[]) as CloudPlan[]);if(!data||data.length<500)break;
   }
   const remoteMap=new Map(remote.map(x=>[x.id,x]));
   const pending=await planPending(),pendingIds=new Set(pending.map(x=>x.id));
   const issues:string[]=[];let completed=0,uploaded=0,downloaded=0;
   async function cloudIds(id:string):Promise<string[]>{
    const rows:CloudExercise[]=[];
    for(let offset=0;;offset+=500){
     const {data,error}=await supabase.from('training_plan_exercises').select('plan_id,exercise_id,position').eq('plan_id',id).order('position').range(offset,offset+499);
     if(error)throw error;rows.push(...(data||[]) as CloudExercise[]);if(!data||data.length<500)break;
    }
    return rows.sort((a,b)=>a.position-b.position).map(x=>x.exercise_id);
   }
   async function matches(change:PlanChange,cloud:CloudPlan){
    return change.kind==='update'&&!!change.plan&&!cloud.deleted_at&&cloud.name===change.plan.name&&JSON.stringify(await cloudIds(change.id))===JSON.stringify(change.plan.exerciseIds);
   }
   for(const change of pending){
    const cloud=remoteMap.get(change.id);
    if(!cloud){issues.push(`Plán ${change.id}: nenalezen v cloudu.`);continue;}
    if(change.kind==='delete'&&cloud.deleted_at){if(await completePlanSync(change,cloud.revision))completed++;continue;}
    if(await matches(change,cloud)){if(await completePlanSync(change,cloud.revision))completed++;continue;}
    if(change.baseRevision===null){issues.push(`Plán ${change.id}: chybí výchozí revize.`);continue;}
    if(cloud.deleted_at||cloud.revision!==change.baseRevision){issues.push(`Plán ${change.id}: konflikt revizí.`);continue;}
    const {data:{user:latest},error:latestError}=await supabase.auth.getUser();
    if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
    if(change.kind==='update'&&(!change.plan?.name.trim()||!change.plan.exerciseIds.length)){issues.push(`Plán ${change.id}: neplatná úprava.`);continue;}
    const result=change.kind==='update'
     ?await supabase.rpc('update_training_plan',{p_id:change.id,p_expected_revision:change.baseRevision,p_name:change.plan!.name,p_exercise_ids:change.plan!.exerciseIds})
     :await supabase.rpc('delete_training_plan',{p_id:change.id,p_expected_revision:change.baseRevision});
    if(result.error){issues.push(`Plán ${change.id}: ${result.error.message}`);continue;}
    const revision=Number(result.data);if(!Number.isSafeInteger(revision))throw Error('Neplatná revize RPC.');
    if(await completePlanSync(change,revision))completed++;
   }
   const deleted=remote.filter(x=>!!x.deleted_at&&!pendingIds.has(x.id));
   const removedIds:string[]=[];
   if(deleted.length){
    const db=await getUserDB();
    const tx=db.transaction(['plans','plan_sync_meta','plan_outbox'],'readwrite');
    for(const cloud of deleted){
     if(await tx.objectStore('plan_outbox').get(cloud.id))continue;
     if(await tx.objectStore('plans').get(cloud.id)){await tx.objectStore('plans').delete(cloud.id);removedIds.push(cloud.id);}
     await tx.objectStore('plan_sync_meta').put({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:[],deleted:true});
    }
    await tx.done;
   }
   // Existing plans: download cloud updates only if local state still matches the last known snapshot.
   const updated:TrainingPlan[]=[];
   const db=await getUserDB();
   for(const cloud of remote){
    if(cloud.deleted_at||pendingIds.has(cloud.id))continue;
    const lp=local.find(x=>x.id===cloud.id);
    if(!lp)continue;
    const ids=await cloudIds(cloud.id);
    const incoming:TrainingPlan={id:cloud.id,name:cloud.name,exerciseIds:ids};
    if(!ids.length||ids.some(x=>!x)){issues.push(`Plán ${cloud.id}: neplatný seznam cviků.`);continue;}
    if(same(lp,incoming)){
     await rememberPlanSnapshot({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:ids,deleted:false});
     continue;
    }
    const tx=db.transaction(['plans','plan_sync_meta','plan_outbox'],'readwrite');
    const queued=await tx.objectStore('plan_outbox').get(cloud.id);
    const current=await tx.objectStore('plans').get(cloud.id) as TrainingPlan|undefined;
    const snapshot=await tx.objectStore('plan_sync_meta').get(cloud.id) as PlanSnapshot|undefined;
    const safe=!!current&&!queued&&!!snapshot&&!snapshot.deleted&&
     current.name===snapshot.name&&JSON.stringify(current.exerciseIds)===JSON.stringify(snapshot.exerciseIds);
    if(safe){
     await tx.objectStore('plans').put(incoming);
     await tx.objectStore('plan_sync_meta').put({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:ids,deleted:false});
     updated.push(incoming);
    }else{
     issues.push(`Plán ${cloud.id}: lokální změna bez potvrzené shody, cloudová úprava nepřepsána.`);
    }
    await tx.done;
   }
   const fresh=local.filter(x=>!remoteMap.has(x.id)&&!pendingIds.has(x.id)&&!callbacks.current.ignoredIds.includes(x.id));
   for(const plan of fresh){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(plan.id))throw Error(`Neplatné UUID: ${plan.name}`);
    if(!plan.name.trim()||!plan.exerciseIds.length)throw Error(`Neplatný plán: ${plan.name}`);
    const {data,error}=await supabase.rpc('create_training_plan',{p_id:plan.id,p_name:plan.name,p_exercise_ids:plan.exerciseIds});
    if(error){issues.push(`Nelze odeslat ${plan.name}: ${error.message}`);continue;}
    if(data!==plan.id)throw Error('RPC vrátila jiné ID.');uploaded++;
   }
   const localIds=new Set(local.map(x=>x.id));
   const missing=remote.filter(x=>!x.deleted_at&&!localIds.has(x.id)&&!pendingIds.has(x.id)&&!callbacks.current.ignoredIds.includes(x.id));
   const accepted:TrainingPlan[]=[];
   for(const plan of missing){
    const ids=await cloudIds(plan.id);
    if(!ids.length||ids.some(x=>!x))throw Error(`Neplatný seznam cviků: ${plan.name}`);
    if((await getPlans()).some(x=>x.id===plan.id)||callbacks.current.ignoredIds.includes(plan.id))continue;
    const incoming={id:plan.id,name:plan.name,exerciseIds:ids};
    await putPlan(incoming);
    await rememberPlanSnapshot({id:plan.id,revision:plan.revision,name:plan.name,exerciseIds:ids,deleted:false});
    accepted.push(incoming);downloaded++;
   }
   const {data:{user:latest},error:latestError}=await supabase.auth.getUser();
   if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
   const left=(await planPending()).length;
   if(alive.current){
    if(removedIds.length)callbacks.current.onRemoved(removedIds);
    if(accepted.length)callbacks.current.onDownloaded(accepted);
    if(updated.length)callbacks.current.onUpdated(updated);
    setStatus(`✓ Odesláno ${uploaded}, staženo ${downloaded}, aktualizováno ${updated.length}, odstraněno ${removedIds.length}. Offline změny potvrzeny ${completed}. Čekající: ${left}.${issues.length?' ⚠️ '+issues.join(' | '):''}`);
   }
  }catch(e){if(alive.current)setStatus(`Synchronizace plánů selhala: ${e instanceof Error?e.message:String(e)}`);}
  finally{running.current=false;if(alive.current)setBusy(false);}
 }
 useEffect(()=>{setTarget(document.getElementById('plan-sync-advanced'));},[]);
 useEffect(()=>{
  alive.current=true;const timer=window.setInterval(()=>void sync(),30000);
  const focus=()=>void sync();const onlineHandler=()=>{setOnline(true);void sync();};const offlineHandler=()=>setOnline(false);window.addEventListener('focus',focus);window.addEventListener('online',onlineHandler);window.addEventListener('offline',offlineHandler);void sync();
  return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',onlineHandler);window.removeEventListener('offline',offlineHandler);};
 },[]);
 const error=status.startsWith('Synchronizace plánů selhala')||status.includes('⚠️');
 const label=!online?'📴 Offline':busy?'🔄 Synchronizuji…':error?'⚠️ Chyba synchronizace':'✅ Synchronizováno';
 return target?createPortal(<section className="card" aria-label="Synchronizace plánů">
  <h3>☁️ Synchronizace plánů</h3>
  <p role="status">{label}</p>
  <details><summary>Podrobnosti synchronizace plánů</summary>
   <p className="muted">Automatická kontrola každých 30 sekund při otevřené aplikaci. Offline změny zůstávají uložené do obnovení připojení.</p>
   <p>{status}</p>
   <button type="button" className="outline" disabled={busy||!online} onClick={()=>void sync()}>Synchronizovat nyní</button>
  </details>
 </section>,target):null;
}
