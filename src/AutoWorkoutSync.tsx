import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putWorkout} from './db';
import type {Workout,WorkoutExercise,SetEntry} from './types';

type CloudWorkout={id:string;started_at:string;finished_at:string|null;notes:string};
type Block={id:string;workout_id:string;exercise_id:string;position:number};
type CloudSet={id:string;workout_id:string;workout_exercise_id:string|null;position:number;weight:number;reps:number;completed:boolean};

async function paged<T>(table:string,fields:string,filter:(q:any)=>any):Promise<T[]>{
 const all:T[]=[];
 for(let offset=0;;offset+=500){const {data,error}=await filter(supabase.from(table).select(fields)).order('id').range(offset,offset+499);
  if(error)throw error;all.push(...(data||[]) as T[]);if(!data||data.length<500)break;
 }return all;
}
function reconstruct(w:CloudWorkout,blocks:Block[],sets:CloudSet[]):Workout{
 if(!w.finished_at||!Number.isFinite(Date.parse(w.started_at))||!Number.isFinite(Date.parse(w.finished_at)))throw Error(`Neplatné datum tréninku ${w.id}`);
 if(!blocks.length||new Set(blocks.map(x=>x.id)).size!==blocks.length)throw Error(`Neplatné cviky ${w.id}`);
 const ids=new Set(blocks.map(x=>x.id));if(sets.some(s=>!s.workout_exercise_id||!ids.has(s.workout_exercise_id)))throw Error(`Chybí vazba série v tréninku ${w.id}`);
 const exercises:WorkoutExercise[]=[...blocks].sort((a,b)=>a.position-b.position).map(b=>({id:b.id,exerciseId:b.exercise_id,sets:sets.filter(s=>s.workout_exercise_id===b.id).sort((a,b)=>a.position-b.position).map(s=>({id:s.id,weightKg:Number(s.weight),reps:s.reps,completed:s.completed} as SetEntry))}));
 if(!exercises.some(e=>e.sets.some(s=>s.completed)))throw Error(`Trénink ${w.id} nemá dokončenou sérii`);
 return {id:w.id,startedAt:w.started_at,finishedAt:w.finished_at,note:w.notes||'',exercises};
}
function signature(w:Workout):string{return JSON.stringify({start:new Date(w.startedAt).getTime(),finish:new Date(w.finishedAt!).getTime(),note:w.note||'',exercises:w.exercises.map(e=>({id:e.id,exerciseId:e.exerciseId,sets:e.sets.map(s=>({id:s.id,weightKg:s.weightKg,reps:s.reps,completed:s.completed}))}))})}
export default function AutoWorkoutSync({onImported,visible}:{onImported:(items:Workout[])=>void;visible:boolean}){
 const [status,setStatus]=useState('Čeká na první synchronizaci');const [busy,setBusy]=useState(false);
 const imported=useRef(onImported);imported.current=onImported;
 const alive=useRef(true);const running=useRef(false);
 async function sync(){
  if(running.current||!navigator.onLine)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!user)throw Error('Přihlášení vypršelo');
   const uid=user.id;const local=(await loadAll()).workouts.filter(w=>Boolean(w.finishedAt));
   const remote=await paged<CloudWorkout>('workouts','id,started_at,finished_at,notes',q=>q.eq('user_id',uid).not('finished_at','is',null));
   const remoteIds=new Set(remote.map(w=>w.id));
   const remoteAllIds=remote.map(w=>w.id);
   const blocks:Block[]=[];const sets:CloudSet[]=[];
   for(let i=0;i<remoteAllIds.length;i+=50){const batch=remoteAllIds.slice(i,i+50);
    blocks.push(...await paged<Block>('workout_exercises','id,workout_id,exercise_id,position',q=>q.in('workout_id',batch)));
    sets.push(...await paged<CloudSet>('workout_sets','id,workout_id,workout_exercise_id,position,weight,reps,completed',q=>q.in('workout_id',batch)));
   }
   const cloudWorkouts=remote.map(w=>reconstruct(w,blocks.filter(b=>b.workout_id===w.id),sets.filter(s=>s.workout_id===w.id)));
   const byCloud=new Map(cloudWorkouts.map(w=>[w.id,w]));
   const conflicts=local.filter(w=>{const c=byCloud.get(w.id);return c&&signature(w)!==signature(c)});
   if(conflicts.length){if(alive.current)setStatus(`⚠️ ${conflicts.length} tréninků má stejné ID, ale rozdílná data. Synchronizace zastavena, nic se nepřepisuje.`);return}
   const toUpload=local.filter(w=>!remoteIds.has(w.id));
   let uploaded=0;
   for(const w of toUpload){
    const {data,error}=await supabase.rpc('save_completed_workout',{p_workout:w});
    if(error){
     // Could be a retry after a successful RPC whose response was lost. Stop and re-read on next pass.
     if(alive.current)setStatus(`⚠️ Uložení tréninku ${w.id} nelze potvrdit: ${error.message}. Opakuj synchronizaci; nic se nepřepisuje.`);
     return;
    }
    if(data!==w.id)throw Error('RPC vrátila jiné ID');uploaded++;
   }
   const {data:{user:now},error:checkError}=await supabase.auth.getUser();if(checkError||now?.id!==uid)throw Error('Účet se během synchronizace změnil');
   const localIds=new Set((await loadAll()).workouts.map(w=>w.id));
   const missing=cloudWorkouts.filter(w=>!localIds.has(w.id));
   let downloaded=0;for(const w of missing){await putWorkout(w);downloaded++}
   if(alive.current){if(missing.length)imported.current(missing);setStatus(`✓ Hotovo: ↑ ${uploaded} nových tréninků, ↓ ${downloaded} chybějících tréninků. Rozpracované tréninky zůstávají lokálně.`)}
  }catch(e){if(alive.current)setStatus(`Synchronizace selhala: ${e instanceof Error?e.message:String(e)}. Lokální data se nemažou.`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;const timer=window.setInterval(()=>void sync(),30000);const reconnect=()=>void sync();window.addEventListener('online',reconnect);window.addEventListener('focus',reconnect);void sync();return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('online',reconnect);window.removeEventListener('focus',reconnect)}},[]);
 if(!visible)return null;
 return <section className="card"><h2>☁️ Automatická synchronizace historie (DEV)</h2><p className="muted">Dokončené tréninky se odesílají a chybějící stahují. Rozpracované zůstávají lokálně. Úpravy a mazání synchronizovaných tréninků zatím vyžadují samostatné řešení.</p><p role="status">{busy?'Synchronizuji…':status}</p><button className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button></section>;
}
