import {rememberPlanSnapshot,planPending} from './PlanOutbox';
import {useEffect,useRef,useState} from 'react';
import {getPlans,putPlan,type TrainingPlan} from './db';
import {supabase} from './supabase';

type CloudPlan={id:string;name:string;deleted_at:string|null;revision:number};
type CloudExercise={plan_id:string;exercise_id:string;position:number};
export default function PlanCreateSync({onDownloaded,ignoredIds}:{onDownloaded:(plans:TrainingPlan[])=>void;ignoredIds:string[]}){
 const [status,setStatus]=useState('Čeká na synchronizaci plánů.');
 const [busy,setBusy]=useState(false);
 const running=useRef(false);const alive=useRef(true);
 const callback=useRef(onDownloaded);callback.current=onDownloaded;
 const ignored=useRef(ignoredIds);ignored.current=ignoredIds;
 async function sync(){
  if(running.current||!navigator.onLine)return;
  running.current=true;if(alive.current)setBusy(true);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError)throw authError;if(!user)throw Error('Přihlášení vypršelo.');
   const uid=user.id;const local=await getPlans();const remote:CloudPlan[]=[];
   for(let offset=0;;offset+=500){
    const {data,error}=await supabase.from('training_plans').select('id,name,deleted_at,revision').eq('user_id',uid).order('id').range(offset,offset+499);
    if(error)throw error;remote.push(...(data||[]) as CloudPlan[]);if(!data||data.length<500)break;
   }
   const remoteMap=new Map(remote.map(p=>[p.id,p]));
   const pending=await planPending();const pendingIds=new Set(pending.map(p=>p.id));
   // Snapshot pouze při známé shodě lokálního a cloudového plánu.
   // V tomto kroku se čekající operace záměrně NEODESÍLAJÍ.
   for(const cloud of remote){
    if(pendingIds.has(cloud.id)||cloud.deleted_at)continue;
    const lp=local.find(p=>p.id===cloud.id);
    if(!lp||lp.name!==cloud.name)continue;
    const {data:rows,error:rowsError}=await supabase.from('training_plan_exercises').select('exercise_id,position').eq('plan_id',cloud.id).order('position');
    if(rowsError)throw rowsError;
    const ids=(rows||[]).map(x=>x.exercise_id);
    if(JSON.stringify(ids)!==JSON.stringify(lp.exerciseIds))continue;
    await rememberPlanSnapshot({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:ids,deleted:false});
   }
   const fresh=local.filter(p=>!remoteMap.has(p.id)&&!ignored.current.includes(p.id));
   let uploaded=0;
   for(const p of fresh){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(p.id))throw Error(`Neplatné UUID plánu: ${p.name}`);
    if(!p.name.trim()||!p.exerciseIds.length)throw Error(`Neplatný plán: ${p.name}`);
    const {data,error}=await supabase.rpc('create_training_plan',{p_id:p.id,p_name:p.name,p_exercise_ids:p.exerciseIds});
    if(error){if(alive.current)setStatus(`⚠️ Nelze odeslat ${p.name}: ${error.message}`);return}
    if(data!==p.id)throw Error('RPC vrátila jiné ID.');uploaded++;
   }
   const localIds=new Set(local.map(p=>p.id));
   const missing=remote.filter(p=>!p.deleted_at&&!localIds.has(p.id)&&!ignored.current.includes(p.id));
   const cloudExercises:CloudExercise[]=[];
   for(let i=0;i<missing.length;i+=50){const batch=missing.slice(i,i+50).map(p=>p.id);
    for(let offset=0;;offset+=500){
     const {data,error}=await supabase.from('training_plan_exercises').select('plan_id,exercise_id,position').in('plan_id',batch).order('position').range(offset,offset+499);
     if(error)throw error;cloudExercises.push(...(data||[]) as CloudExercise[]);if(!data||data.length<500)break;
    }
   }
   const downloads=missing.map(p=>{
    const rows=cloudExercises.filter(x=>x.plan_id===p.id).sort((a,b)=>a.position-b.position);
    if(!rows.length||rows.some((x,i)=>x.position!==i||!x.exercise_id))throw Error(`Neplatný seznam cviků plánu ${p.name}`);
    return {id:p.id,name:p.name,exerciseIds:rows.map(x=>x.exercise_id)} as TrainingPlan;
   });
   const {data:{user:latest},error:latestError}=await supabase.auth.getUser();if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
   let downloaded=0;for(const p of downloads){const current=await getPlans();if(current.some(x=>x.id===p.id)||ignored.current.includes(p.id))continue;await putPlan(p);downloaded++}
   if(alive.current){if(downloaded)callback.current(downloads);setStatus(`✓ Nové plány: odesláno ${uploaded}, staženo ${downloaded}. Čekající offline změny: ${pending.length}; zatím bez automatického odeslání.`)}
  }catch(e){if(alive.current)setStatus(`Synchronizace plánů selhala: ${e instanceof Error?e.message:String(e)}`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;const timer=window.setInterval(()=>void sync(),30000);const focus=()=>void sync();window.addEventListener('focus',focus);window.addEventListener('online',focus);void sync();return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',focus)}},[]);
 return <section className="card"><h3>☁️ Synchronizace plánů DEV</h3><p className="muted">Nové plány se automaticky odesílají a chybějící stahují. Úpravy a odstranění zatím zůstávají lokální.</p><p role="status">{busy?'Synchronizuji…':status}</p><button type="button" className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button></section>;
}
