import {completePlanSync,planPending,rememberPlanSnapshot,type PlanChange} from './PlanOutbox';
import {useEffect,useRef,useState} from 'react';
import {getPlans,putPlan,type TrainingPlan} from './db';
import {supabase} from './supabase';

type CloudPlan={id:string;name:string;deleted_at:string|null;revision:number};
type CloudExercise={plan_id:string;exercise_id:string;position:number};

export default function PlanCreateSync({onDownloaded,ignoredIds}:{onDownloaded:(plans:TrainingPlan[])=>void;ignoredIds:string[]}) {
  const [status,setStatus]=useState('Čeká na synchronizaci plánů.');
  const [busy,setBusy]=useState(false);
  const running=useRef(false);
  const alive=useRef(true);
  const callback=useRef(onDownloaded);callback.current=onDownloaded;
  const ignored=useRef(ignoredIds);ignored.current=ignoredIds;

  async function sync() {
    if(running.current||!navigator.onLine)return;
    running.current=true;
    if(alive.current)setBusy(true);
    try {
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw Error('Přihlášení vypršelo.');
      const uid=user.id;
      const local=await getPlans();
      const remote:CloudPlan[]=[];
      for(let offset=0;;offset+=500) {
        const {data,error}=await supabase.from('training_plans').select('id,name,deleted_at,revision').eq('user_id',uid).order('id').range(offset,offset+499);
        if(error)throw error;
        remote.push(...(data||[]) as CloudPlan[]);
        if(!data||data.length<500)break;
      }
      const remoteMap=new Map(remote.map(p=>[p.id,p]));
      const pending=await planPending();
      const pendingIds=new Set(pending.map(p=>p.id));
      let completed=0;
      const issues:string[]=[];

      async function cloudIds(id:string):Promise<string[]> {
        const rows:CloudExercise[]=[];
        for(let offset=0;;offset+=500) {
          const {data,error}=await supabase.from('training_plan_exercises').select('plan_id,exercise_id,position').eq('plan_id',id).order('position').range(offset,offset+499);
          if(error)throw error;
          rows.push(...(data||[]) as CloudExercise[]);
          if(!data||data.length<500)break;
        }
        return rows.sort((a,b)=>a.position-b.position).map(r=>r.exercise_id);
      }
      const matches=async(change:PlanChange,cloud:CloudPlan):Promise<boolean> => {
        if(change.kind!=='update'||!change.plan||cloud.deleted_at||cloud.name!==change.plan.name)return false;
        return JSON.stringify(await cloudIds(change.id))===JSON.stringify(change.plan.exerciseIds);
      };
      // Existing matching cloud state can be acknowledged without another write.
      // Do not infer a missing base revision from cloud revision.
      for(const change of pending) {
        const cloud=remoteMap.get(change.id);
        if(!cloud){issues.push(`Plán ${change.id}: nenalezen v cloudu.`);continue;}
        if(change.kind==='delete'&&cloud.deleted_at) {
          if(await completePlanSync(change,cloud.revision))completed++;
          continue;
        }
        if(await matches(change,cloud)) {
          if(await completePlanSync(change,cloud.revision))completed++;
          continue;
        }
        if(change.baseRevision===null) {
          issues.push(`Plán ${change.id}: chybí výchozí revize, vyžaduje ruční vyřešení.`);
          continue;
        }
        if(cloud.deleted_at||cloud.revision!==change.baseRevision) {
          issues.push(`Plán ${change.id}: konflikt revizí, změna zůstává offline.`);
          continue;
        }
        const {data:{user:latest},error:latestError}=await supabase.auth.getUser();
        if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
        const args=change.kind==='update'
          ? {p_id:change.id,p_expected_revision:change.baseRevision,p_name:change.plan?.name,p_exercise_ids:change.plan?.exerciseIds}
          : {p_id:change.id,p_expected_revision:change.baseRevision};
        if(change.kind==='update'&&(!change.plan?.name.trim()||!change.plan.exerciseIds.length)) {
          issues.push(`Plán ${change.id}: neplatná offline úprava.`);continue;
        }
        const result=change.kind==='update'
          ? await supabase.rpc('update_training_plan',args as {p_id:string;p_expected_revision:number;p_name:string;p_exercise_ids:string[]})
          : await supabase.rpc('delete_training_plan',args as {p_id:string;p_expected_revision:number});
        if(result.error){issues.push(`Plán ${change.id}: ${result.error.message}`);continue;}
        const revision=Number(result.data);
        if(!Number.isSafeInteger(revision))throw Error('RPC nevrátila platnou revizi.');
        if(await completePlanSync(change,revision))completed++;
      }

      // Snapshot only when local and cloud data are demonstrably identical.
      for(const cloud of remote) {
        if(pendingIds.has(cloud.id)||cloud.deleted_at)continue;
        const lp=local.find(p=>p.id===cloud.id);
        if(!lp||lp.name!==cloud.name)continue;
        const ids=await cloudIds(cloud.id);
        if(JSON.stringify(ids)!==JSON.stringify(lp.exerciseIds))continue;
        await rememberPlanSnapshot({id:cloud.id,revision:cloud.revision,name:cloud.name,exerciseIds:ids,deleted:false});
      }
      const fresh=local.filter(p=>!remoteMap.has(p.id)&&!pendingIds.has(p.id)&&!ignored.current.includes(p.id));
      let uploaded=0;
      for(const p of fresh) {
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(p.id))throw Error(`Neplatné UUID plánu: ${p.name}`);
        if(!p.name.trim()||!p.exerciseIds.length)throw Error(`Neplatný plán: ${p.name}`);
        const {data,error}=await supabase.rpc('create_training_plan',{p_id:p.id,p_name:p.name,p_exercise_ids:p.exerciseIds});
        if(error){issues.push(`Nelze odeslat ${p.name}: ${error.message}`);continue;}
        if(data!==p.id)throw Error('RPC vrátila jiné ID.');
        uploaded++;
      }
      const localIds=new Set(local.map(p=>p.id));
      const missing=remote.filter(p=>!p.deleted_at&&!localIds.has(p.id)&&!pendingIds.has(p.id)&&!ignored.current.includes(p.id));
      const downloads:TrainingPlan[]=[];
      for(const p of missing) {
        const ids=await cloudIds(p.id);
        if(!ids.length||ids.some(id=>!id))throw Error(`Neplatný seznam cviků plánu ${p.name}`);
        downloads.push({id:p.id,name:p.name,exerciseIds:ids});
      }
      const {data:{user:latest},error:latestError}=await supabase.auth.getUser();
      if(latestError||latest?.id!==uid)throw Error('Účet se během synchronizace změnil.');
      let downloaded=0;
      const accepted:TrainingPlan[]=[];
      for(const p of downloads) {
        const current=await getPlans();
        if(current.some(x=>x.id===p.id)||ignored.current.includes(p.id))continue;
        await putPlan(p);accepted.push(p);downloaded++;
      }
      const left=(await planPending()).length;
      if(alive.current) {
        if(downloaded)callback.current(accepted);
        setStatus(`✓ Nové plány: odesláno ${uploaded}, staženo ${downloaded}. Offline změny potvrzeny: ${completed}. Čekající: ${left}.${issues.length?' ⚠️ '+issues.join(' | '):''}`);
      }
    } catch(e) {
      if(alive.current)setStatus(`Synchronizace plánů selhala: ${e instanceof Error?e.message:String(e)}`);
    } finally {
      running.current=false;
      if(alive.current)setBusy(false);
    }
  }
  useEffect(()=>{
    alive.current=true;
    const timer=window.setInterval(()=>void sync(),30000);
    const focus=()=>void sync();
    window.addEventListener('focus',focus);
    window.addEventListener('online',focus);
    void sync();
    return ()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',focus);};
  },[]);
  return <section className="card"><h3>☁️ Synchronizace plánů DEV</h3><p className="muted">Nové plány se odesílají a stahují automaticky. Offline úpravy a odstranění se odesílají při připojení; konflikty zůstávají ve frontě.</p><p role="status">{busy?'Synchronizuji…':status}</p><button type="button" className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button></section>;
}
