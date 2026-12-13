import {completePlanSync,planPending,rememberPlanSnapshot,type PlanChange} from './PlanOutbox';
import {useEffect,useRef,useState} from 'react';
import {getPlans,putPlan,type TrainingPlan} from './db';
import {getUserDB} from './userDb';
import {supabase} from './supabase';

type CloudPlan={id:string;name:string;deleted_at:string|null;revision:number};
type CloudExercise={plan_id:string;exercise_id:string;position:number};
export default function PlanCreateSync({onDownloaded,onRemoved,ignoredIds}:{onDownloaded:(plans:TrainingPlan[])=>void;onRemoved:(ids:string[])=>void;ignoredIds:string[]}) {
 const [status,setStatus]=useState('Čeká na synchronizaci plánů.');
 const [busy,setBusy]=useState(false);
 const running=useRef(false),alive=useRef(true);
 const downloadedCallback=useRef(onDownloaded);downloadedCallback.current=onDownloaded;
 const removedCallback=useRef(onRemoved);removedCallback.current=onRemoved;
 const ignored=useRef(ignoredIds);ignored.current=ignoredIds;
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
   // Cloud tombstones: remove local plans atomically, but never discard a pending offline change.
   const deleted=remote.filter(x=>!!x.deleted_at&&!pendingIds.has(x.id));
   const removedIds:string[]=[];
   if(deleted.length){
    const db=await getUserDB();
    const tx=db.transaction(['plans','plan_sync_meta','plan_outbox'],'readwrite');
    for(const cloud of deleted){
     const waiting=await tx.objectStore('plan_outbox').get(cloud.id);
     if(waiting)continue;
     const existing=await tx.objectStore('plans').get(cloud.id);
     if(existing){await tx.objectStore('plans').delete(cloud.id);removedIds.push(cloud.id);}
     await tx.objectStore('plan_sync_meta').put({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:[],deleted:true});
    }
    await tx.done;
   }
   // Keep the existing snapshot and creation/download behavior.
   for(const cloud of remote){
    if(pendingIds.has(cloud.id)||cloud.deleted_at)continue;
    const lp=local.find(x=>x.id===cloud.id);
    if(!lp||lp.name!==cloud.name)continue;
    const ids=await cloudIds(cloud.id);
    if(JSON.stringify(ids)===JSON.stringify(lp.exerciseIds))await rememberPlanSnapshot({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:ids,deleted:false});
   }
   const fresh=local.filter(x=>!remoteMap.has(x.id)&&!pendingIds.has(x.id)&&!ignored.current.includes(x.id));
   for(const plan of fresh){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(plan.id))throw Error(`Neplatné UUID: ${plan.name}`);
    if(!plan.name.trim()||!plan.exerciseIds.length)throw Error(`Neplatný plán: ${plan.name}`);
    const {data,error}=await supabase.rpc('create_training_plan',{p_id:plan.id,p_name:plan.name,p_exercise_ids:plan.exerciseIds});
    if(error){issues.push(`Nelze odeslat ${plan.name}: ${error.message}`);continue;}
    if(data!==plan.id)throw Error('RPC vrátila jiné ID.');uploaded++;
   }
   const localIds=new Set(local.map(x=>x.id));
   const missing=remote.filter(x=>!x.deleted_at&&!localIds.has(x.id)&&!pendingIds.has(x.id)&&!ignored.current.includes(x.id));
   const downloads:TrainingPlan[]=[];
   for(const plan of missing){
    const ids=await cloudIds(plan.id);
    if(!ids.length||ids.some(x=>!x))throw Error(`Neplatný seznam cviků: ${plan.name}`);
    downloads.push({id:plan.id,name:plan.name,exerciseIds:ids});
   }
   const {data:{user:latest},error:latestError}=await supabase.auth.getUser();
   if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
   const accepted:TrainingPlan[]=[];
   for(const plan of downloads){
    if((await getPlans()).some(x=>x.id===plan.id)||ignored.current.includes(plan.id))continue;
    await putPlan(plan);accepted.push(plan);downloaded++;
   }
   const left=(await planPending()).length;
   if(alive.current){
    if(removedIds.length)removedCallback.current(removedIds);
    if(accepted.length)downloadedCallback.current(accepted);
    setStatus(`✓ Odesláno ${uploaded}, staženo ${downloaded}, odstraněno na tomto zařízení ${removedIds.length}. Offline změny potvrzeny ${completed}. Čekající: ${left}.${issues.length?' ⚠️ '+issues.join(' | '):''}`);
   }
  }catch(e){if(alive.current)setStatus(`Synchronizace plánů selhala: ${e instanceof Error?e.message:String(e)}`);}
  finally{running.current=false;if(alive.current)setBusy(false);}
 }
 useEffect(()=>{
  alive.current=true;const timer=window.setInterval(()=>void sync(),30000);
  const focus=()=>void sync();window.addEventListener('focus',focus);window.addEventListener('online',focus);void sync();
  return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',focus);};
 },[]);
 return <section className="card"><h3>☁️ Synchronizace plánů DEV</h3><p className="muted">Nové plány, offline změny i cloudová odstranění se synchronizují. Konflikty zůstávají ve frontě.</p><p role="status">{busy?'Synchronizuji…':status}</p><button type="button" className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button></section>;
}
