import {stagePlanUpdate,stagePlanDelete} from './PlanOutbox';
import {supabase} from './supabase';
import {hiddenExerciseIds} from './AutoExerciseSync';
import {userStorageKey} from './userDb';
import PlanCreateSync from './PlanCreateSync';
import {useEffect,useState} from 'react';
import {getPlans,putPlan,removePlan} from './db';
import type {TrainingPlan} from './db';
import type {Exercise} from './types';

export default function Plans({exercises,onStart}:{exercises:Exercise[];onStart:(p:TrainingPlan)=>void}){
 const [plans,setPlans]=useState<TrainingPlan[]>([]);
 const [hidden,setHidden]=useState<string[]>(()=>hiddenExerciseIds());
 const [removedPlanIds,setRemovedPlanIds]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem(userStorageKey('busirna-removed-plans'))||'[]') as string[]}catch{return []}});
 const [editing,setEditing]=useState<string|null>(null);
 const [name,setName]=useState('');const [ids,setIds]=useState<string[]>([]);
 const [picker,setPicker]=useState(false);const [query,setQuery]=useState('');const [group,setGroup]=useState('Vše');
 const [message,setMessage]=useState('');const [working,setWorking]=useState(false);
 const [editorRevision,setEditorRevision]=useState<number|null>(null);
 useEffect(()=>{void getPlans().then(setPlans).catch(()=>setMessage('Plány se nepodařilo načíst'))},[]);
 useEffect(()=>{const refresh=()=>setHidden(hiddenExerciseIds());window.addEventListener('focus',refresh);const timer=window.setInterval(refresh,5000);return()=>{window.removeEventListener('focus',refresh);window.clearInterval(timer)}},[]);
 const onCloudRemoved=(removed:string[])=>{
  const idsToRemove=new Set(removed);
  setPlans(old=>old.filter(p=>!idsToRemove.has(p.id)));
  setRemovedPlanIds(old=>{
   const next=[...new Set([...old,...removed])];
   localStorage.setItem(userStorageKey('busirna-removed-plans'),JSON.stringify(next));
   return next;
  });
  if(editing&&idsToRemove.has(editing)){setEditing(null);setMessage('Plán byl odstraněn na jiném zařízení.');}
 };
 const onCloudUpdated=(incoming:TrainingPlan[])=>{
  const changed=new Map(incoming.map(p=>[p.id,p]));
  setPlans(old=>old.map(p=>changed.get(p.id)??p));
  if(editing&&editing!=='new'&&changed.has(editing)){
   setEditing(null);setEditorRevision(null);
   setMessage('Plán byl aktualizován na jiném zařízení. Otevři editor znovu.');
  }
 };
 const fetchCloud=async(id:string)=>{
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError)throw authError;if(!user)throw Error('Nejsi přihlášen');
  const {data,error}=await supabase.from('training_plans').select('id,name,revision,deleted_at').eq('id',id).eq('user_id',user.id).maybeSingle();
  if(error)throw error;if(!data||data.deleted_at)return null;
  const {data:rows,error:rowsError}=await supabase.from('training_plan_exercises').select('exercise_id,position').eq('plan_id',id).order('position');
  if(rowsError)throw rowsError;
  return {revision:Number(data.revision),name:data.name,exerciseIds:(rows||[]).map(x=>x.exercise_id)};
 };
 const openEditor=async(p?:TrainingPlan)=>{
  setMessage('');setPicker(false);setEditorRevision(null);
  if(!p){setEditing('new');setName('');setIds([]);return;}
  if(!navigator.onLine){setEditing(p.id);setName(p.name);setIds([...p.exerciseIds]);return;}
  setWorking(true);
  try{
   const cloud=await fetchCloud(p.id);
   if(!cloud)throw Error('Plán zatím není v cloudu. Počkej na synchronizaci nového plánu.');
   if(cloud.name!==p.name||JSON.stringify(cloud.exerciseIds)!==JSON.stringify(p.exerciseIds))throw Error('Lokální a cloudová verze se liší. Úprava byla zastavena, aby nedošlo k přepsání dat.');
   setEditorRevision(cloud.revision);setEditing(p.id);setName(p.name);setIds([...p.exerciseIds]);
  }catch(e){setMessage(e instanceof Error?e.message:String(e))}finally{setWorking(false)}
 };
 const save=async()=>{
  const title=name.trim();if(!title||!ids.length){setMessage('Vyplň název a vyber alespoň jeden cvik');return;}
  if(editing==='new'){
   const plan:TrainingPlan={id:crypto.randomUUID(),name:title,exerciseIds:[...ids]};
   try{await putPlan(plan);setPlans(old=>[...old,plan]);setEditing(null);setMessage('Nový plán uložen lokálně; čeká na cloudovou synchronizaci')}catch{setMessage('Uložení plánu selhalo')}
   return;
  }
  if(!editing){setMessage('Není vybraný plán.');return;}
  if(navigator.onLine&&editorRevision===null){setMessage('Chybí známá cloudová revize.');return;}
  setWorking(true);
  try{
   if(!navigator.onLine){const plan:TrainingPlan={id:editing,name:title,exerciseIds:[...ids]};await stagePlanUpdate(plan);setPlans(old=>old.map(x=>x.id===plan.id?plan:x));setEditing(null);setMessage('Úprava uložena offline do fronty; odešle se po obnovení připojení.');return;}
   const {data,error}=await supabase.rpc('update_training_plan',{p_id:editing,p_expected_revision:editorRevision,p_name:title,p_exercise_ids:ids});
   if(error)throw error;
   const plan:TrainingPlan={id:editing,name:title,exerciseIds:[...ids]};
   await putPlan(plan);setPlans(old=>old.map(x=>x.id===plan.id?plan:x));setEditing(null);setEditorRevision(Number(data));setMessage('Plán aktualizován v Supabase a lokálně');
  }catch(e){setMessage('Úprava nebyla potvrzena: '+(e instanceof Error?e.message:String(e)))}finally{setWorking(false)}
 };
 const remove=async(p:TrainingPlan)=>{
  if(!confirm(`Opravdu skrýt plán ${p.name} na všech zařízeních?`))return;
  setWorking(true);
  try{
   if(!navigator.onLine){await stagePlanDelete(p.id);const removed=[...new Set([...removedPlanIds,p.id])];localStorage.setItem(userStorageKey('busirna-removed-plans'),JSON.stringify(removed));setRemovedPlanIds(removed);setPlans(old=>old.filter(x=>x.id!==p.id));setMessage('Plán skryt offline; odstranění čeká na potvrzení v cloudu.');return;}
   const cloud=await fetchCloud(p.id);
   if(!cloud)throw Error('Plán v cloudu nebyl nalezen.');
   if(cloud.name!==p.name||JSON.stringify(cloud.exerciseIds)!==JSON.stringify(p.exerciseIds))throw Error('Cloudová verze se změnila. Odstranění zastaveno.');
   const {error}=await supabase.rpc('delete_training_plan',{p_id:p.id,p_expected_revision:cloud.revision});
   if(error)throw error;
   await removePlan(p.id);
   const removed=[...new Set([...removedPlanIds,p.id])];localStorage.setItem(userStorageKey('busirna-removed-plans'),JSON.stringify(removed));setRemovedPlanIds(removed);setPlans(old=>old.filter(x=>x.id!==p.id));setMessage('Plán označen jako odstraněný v Supabase');
  }catch(e){setMessage('Odstranění selhalo: '+(e instanceof Error?e.message:String(e)))}finally{setWorking(false)}
 };
 const move=(index:number,delta:number)=>setIds(old=>{const next=[...old];const j=index+delta;if(j<0||j>=next.length)return old;[next[index],next[j]]=[next[j],next[index]];return next});
 const available=exercises.filter(e=>!hidden.includes(e.id));
 const groups=['Vše',...new Set(available.map(e=>e.muscleGroup))];
 const filtered=available.filter(e=>(group==='Vše'||e.muscleGroup===group)&&e.name.toLocaleLowerCase('cs').includes(query.toLocaleLowerCase('cs'))).sort((a,b)=>a.name.localeCompare(b.name,'cs'));
 const add=(id:string)=>setIds(old=>old.includes(id)?old:[...old,id]);
 return <>
 <PlanCreateSync onDownloaded={incoming=>setPlans(old=>{const merged=[...old];for(const p of incoming)if(!merged.some(x=>x.id===p.id)&&!removedPlanIds.includes(p.id))merged.push(p);return merged})} onUpdated={onCloudUpdated} onRemoved={onCloudRemoved} ignoredIds={removedPlanIds}/>
 <div className="screenheading"><small>TVŮJ TRÉNINKOVÝ PROGRAM</small><h1>Moje plány</h1></div>
 <section className="card plans"><button className="primary" onClick={()=>void openEditor()}>+ Vytvořit plán</button>
 {!plans.length&&<p className="muted">Zatím nemáš žádný plán. Vytvoř si vlastní sestavu cviků.</p>}
 {plans.map(p=><div className="planrow" key={p.id}><b>{p.name}</b><small>{p.exerciseIds.length} cviků</small><div className="planbuttons"><button onClick={()=>onStart(p)}>▶ Zahájit</button><button disabled={working} onClick={()=>void openEditor(p)}>Upravit</button><button disabled={working} onClick={()=>void remove(p)}>Smazat</button></div></div>)}
 {message&&<p role="status">{message}</p>}</section>
 {editing&&<div className="planmodal" role="dialog" aria-modal="true" aria-label="Editor tréninkového plánu"><div className="planmodalbody"><div className="row"><h2>{editing==='new'?'Nový plán':'Upravit plán'}</h2><button className="textbutton" onClick={()=>setEditing(null)}>Zavřít ×</button></div><label>Název plánu<input value={name} maxLength={60} placeholder="Například Pondělí" onChange={e=>setName(e.target.value)}/></label><h3>Cviky v plánu ({ids.length})</h3><p className="muted">Pořadí cviků změníš šipkami.</p><div className="planselected">{ids.map((id,i)=>{const ex=exercises.find(e=>e.id===id);return <div className="planselectedrow" key={id}><img src={`${import.meta.env.BASE_URL}exercises/${id}.webp`} alt="" onError={e=>{e.currentTarget.style.display='none'}}/><span>{i+1}. {ex?.name||'Neznámý cvik'}{hidden.includes(id)&&' (skrytý cvik)'}</span><button disabled={i===0} aria-label="Posunout nahoru" onClick={()=>move(i,-1)}>↑</button><button disabled={i===ids.length-1} aria-label="Posunout dolů" onClick={()=>move(i,1)}>↓</button><button aria-label="Odebrat cvik" onClick={()=>setIds(old=>old.filter(x=>x!==id))}>×</button></div>})}</div><button className="outline" onClick={()=>{setQuery('');setGroup('Vše');setPicker(true)}}>+ Přidat cvik</button><button className="primary" disabled={working} onClick={()=>void save()}>Uložit plán</button><button className="textbutton" onClick={()=>setEditing(null)}>Zrušit</button>{message&&<p role="status">{message}</p>}</div></div>}
 {editing&&picker&&<div className="planpicker" role="dialog" aria-modal="true" aria-label="Výběr cviku"><div className="planpickerbody"><div className="row"><h2>Vybrat cvik</h2><button className="textbutton" onClick={()=>setPicker(false)}>Hotovo ×</button></div><input autoFocus placeholder="Hledat cvik" value={query} onChange={e=>setQuery(e.target.value)}/><div className="chips">{groups.map(g=><button className={group===g?'selected':''} key={g} onClick={()=>setGroup(g)}>{g}</button>)}</div><div className="pick-list">{filtered.map(e=><button className="pickerexercise" key={e.id} onClick={()=>add(e.id)} disabled={ids.includes(e.id)}><img src={`${import.meta.env.BASE_URL}exercises/${e.id}.webp`} alt="" onError={ev=>{ev.currentTarget.style.display='none'}}/><span><b>{e.name}</b><small>{e.muscleGroup}</small></span><strong>{ids.includes(e.id)?'✓':'+'}</strong></button>)}</div></div></div>}
 </>;
}
