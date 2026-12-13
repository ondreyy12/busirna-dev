import {useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putWorkout} from './db';
import type {Workout,WorkoutExercise,SetEntry} from './types';

type CloudWorkout={id:string;started_at:string;finished_at:string|null;notes:string};
type CloudBlock={id:string;workout_id:string;exercise_id:string;position:number};
type CloudSet={id:string;workout_id:string;workout_exercise_id:string|null;position:number;weight:number;reps:number;completed:boolean};
async function allRows<T>(table:string,columns:string,field:string,ids:string[]):Promise<T[]>{
 const all:T[]=[];
 for(let i=0;i<ids.length;i+=50){const batch=ids.slice(i,i+50);
  for(let from=0;;from+=500){const {data,error}=await supabase.from(table).select(columns).in(field,batch).order('id').range(from,from+499);if(error)throw error;
   all.push(...(data||[]) as T[]);if(!data||data.length<500)break;
  }
 }
 return all;
}
function validate(w:CloudWorkout,blocks:CloudBlock[],sets:CloudSet[]):Workout{
 if(!w.finished_at||!Number.isFinite(Date.parse(w.started_at))||!Number.isFinite(Date.parse(w.finished_at)))throw Error(`Neplatná data tréninku ${w.id}`);
 const sorted=[...blocks].sort((a,b)=>a.position-b.position);
 if(!sorted.length||new Set(sorted.map(x=>x.id)).size!==sorted.length)throw Error(`Neplatné cviky ${w.id}`);
 const known=new Set(sorted.map(x=>x.id));if(sets.some(x=>!x.workout_exercise_id||!known.has(x.workout_exercise_id)))throw Error(`Série bez vazby v tréninku ${w.id}`);
 const exercises:WorkoutExercise[]=sorted.map(b=>({id:b.id,exerciseId:b.exercise_id,sets:sets.filter(s=>s.workout_exercise_id===b.id).sort((a,b)=>a.position-b.position).map(s=>({id:s.id,weightKg:Number(s.weight),reps:s.reps,completed:s.completed} as SetEntry))}));
 if(!exercises.some(e=>e.sets.some(s=>s.completed)))throw Error(`Trénink ${w.id} nemá dokončenou sérii`);
 return {id:w.id,startedAt:w.started_at,finishedAt:w.finished_at,note:w.notes||'',exercises};
}
export default function WorkoutHistoryDownload({onImported}:{onImported:(workouts:Workout[])=>void}){
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('Zatím nestahováno.');
 async function download(){if(busy)return;setBusy(true);setMessage('Načítám cloudovou historii…');
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!user)throw Error('Nejsi přihlášen.');
   const local=(await loadAll()).workouts;const localIds=new Set(local.map(w=>w.id));
   const cloud:CloudWorkout[]=[];
   for(let from=0;;from+=500){const {data,error}=await supabase.from('workouts').select('id,started_at,finished_at,notes').eq('user_id',user.id).not('finished_at','is',null).order('id').range(from,from+499);if(error)throw error;cloud.push(...(data||[]) as CloudWorkout[]);if(!data||data.length<500)break}
   const fresh=cloud.filter(w=>!localIds.has(w.id));if(!fresh.length){setMessage(`Žádné nové tréninky. V cloudu ${cloud.length}, lokálně již přítomné ${cloud.length}.`);return}
   const ids=fresh.map(w=>w.id);
   const blocks=await allRows<CloudBlock>('workout_exercises','id,workout_id,exercise_id,position','workout_id',ids);
   const sets=await allRows<CloudSet>('workout_sets','id,workout_id,workout_exercise_id,position,weight,reps,completed','workout_id',ids);
   const parsed=fresh.map(w=>validate(w,blocks.filter(b=>b.workout_id===w.id),sets.filter(s=>s.workout_id===w.id)));
   if(!confirm(`Stáhnout ${parsed.length} chybějících dokončených tréninků do lokální historie? Existující záznamy se nezmění.`)){setMessage('Stažení zrušeno.');return}
   const {data:current,error:currentError}=await supabase.auth.getUser();if(currentError||current.user?.id!==user.id)throw Error('Přihlášený účet se změnil.');
   let saved=0;for(const w of parsed){const now=(await loadAll()).workouts;if(now.some(x=>x.id===w.id))continue;await putWorkout(w);saved++}
   onImported(parsed);setMessage(`✓ Staženo ${saved} dokončených tréninků. Původní lokální záznamy zachovány.`);
  }catch(e){setMessage(`Chyba: ${e instanceof Error?e.message:JSON.stringify(e)}. Existující historie se nemaže.`)}finally{setBusy(false)}
 }
 return <section className="card"><h2>☁️ Stažení historie (DEV)</h2><p className="muted">Přidává pouze chybějící dokončené tréninky podle UUID. Existující lokální záznamy nepřepisuje. Rozpracované tréninky ignoruje.</p><button className="outline" disabled={busy} onClick={()=>void download()}>{busy?'Načítám…':'Stáhnout historii ze Supabase'}</button><p role="status">{message}</p></section>;
}
