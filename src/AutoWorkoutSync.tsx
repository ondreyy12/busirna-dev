import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putWorkout} from './db';
import {getUserDB} from './userDb';
import {pendingWorkoutChanges,acknowledgeWorkoutChange,getWorkoutSnapshot,rememberWorkoutSnapshot,workoutSignature} from './WorkoutOutbox';
import type {Workout,WorkoutExercise,SetEntry} from './types';

type CloudWorkout={id:string;started_at:string;finished_at:string|null;notes:string;revision:number;deleted_at:string|null};
type Block={id:string;workout_id:string;exercise_id:string;position:number};
type CloudSet={id:string;workout_id:string;workout_exercise_id:string|null;position:number;weight:number;reps:number;completed:boolean};
async function paged<T>(table:string,fields:string,filter:(q:any)=>any):Promise<T[]>{
 const all:T[]=[];
 for(let offset=0;;offset+=500){const {data,error}=await filter(supabase.from(table).select(fields)).order('id').range(offset,offset+499);if(error)throw error;all.push(...(data||[]) as T[]);if(!data||data.length<500)break;}
 return all;
}
function reconstruct(w:CloudWorkout,blocks:Block[],sets:CloudSet[]):Workout{
 if(!w.finished_at||!Number.isFinite(Date.parse(w.started_at))||!Number.isFinite(Date.parse(w.finished_at)))throw Error(`Neplatné datum tréninku ${w.id}`);
 if(!blocks.length||new Set(blocks.map(x=>x.id)).size!==blocks.length)throw Error(`Neplatné cviky ${w.id}`);
 const ids=new Set(blocks.map(x=>x.id));if(sets.some(s=>!s.workout_exercise_id||!ids.has(s.workout_exercise_id)))throw Error(`Chybí vazba série ${w.id}`);
 const exercises:WorkoutExercise[]=[...blocks].sort((a,b)=>a.position-b.position).map(b=>({id:b.id,exerciseId:b.exercise_id,sets:sets.filter(s=>s.workout_exercise_id===b.id).sort((a,b)=>a.position-b.position).map(s=>({id:s.id,weightKg:Number(s.weight),reps:s.reps,completed:s.completed} as SetEntry))}));
 if(!exercises.some(e=>e.sets.some(s=>s.completed)))throw Error(`Trénink ${w.id} nemá dokončenou sérii`);
 return {id:w.id,startedAt:w.started_at,finishedAt:w.finished_at,note:w.notes||'',exercises};
}
export default function AutoWorkoutSync({onImported,onUpdated,onRemoved,visible}:{onImported:(items:Workout[])=>void;onUpdated:(items:Workout[])=>void;onRemoved:(ids:string[])=>void;visible:boolean}){
 const [status,setStatus]=useState('Čeká na první synchronizaci'),[busy,setBusy]=useState(false);
 const callbacks=useRef({onImported,onUpdated,onRemoved});callbacks.current={onImported,onUpdated,onRemoved};
 const alive=useRef(true),running=useRef(false);
 async function sync(){
  if(running.current||!navigator.onLine)return;running.current=true;if(alive.current)setBusy(true);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!user)throw Error('Přihlášení vypršelo');
   const uid=user.id;
   const remote=await paged<CloudWorkout>('workouts','id,started_at,finished_at,notes,revision,deleted_at',q=>q.eq('user_id',uid).not('finished_at','is',null));
   const remoteMap=new Map(remote.map(w=>[w.id,w]));
   const ids=remote.filter(w=>!w.deleted_at).map(w=>w.id);
   const blocks:Block[]=[],sets:CloudSet[]=[];
   for(let i=0;i<ids.length;i+=50){const batch=ids.slice(i,i+50);blocks.push(...await paged<Block>('workout_exercises','id,workout_id,exercise_id,position',q=>q.in('workout_id',batch)));sets.push(...await paged<CloudSet>('workout_sets','id,workout_id,workout_exercise_id,position,weight,reps,completed',q=>q.in('workout_id',batch)));}
   const cloudWorkouts=remote.filter(w=>!w.deleted_at).map(w=>reconstruct(w,blocks.filter(b=>b.workout_id===w.id),sets.filter(s=>s.workout_id===w.id)));
   const byCloud=new Map(cloudWorkouts.map(w=>[w.id,w]));
   const queued=await pendingWorkoutChanges(),queuedIds=new Set(queued.map(q=>q.id));
   const issues:string[]=[];let uploaded=0,confirmed=0;
   for(const op of queued){
    const row=remoteMap.get(op.id);
    if(!row){issues.push(`Trénink ${op.id}: není v cloudu.`);continue;}
    if(op.kind==='delete'&&row.deleted_at){if(await acknowledgeWorkoutChange(op,row.revision))confirmed++;continue;}
    const cloud=byCloud.get(op.id);
    if(op.kind==='update'&&op.workout&&cloud&&!row.deleted_at&&workoutSignature(op.workout)===workoutSignature(cloud)){
     if(await acknowledgeWorkoutChange(op,row.revision))confirmed++;continue;
    }
    if(op.baseRevision===null||row.deleted_at||row.revision!==op.baseRevision){issues.push(`Trénink ${op.id}: chybí revize nebo konflikt.`);continue;}
    const {data:{user:check},error:checkError}=await supabase.auth.getUser();
    if(checkError||check?.id!==uid)throw Error('Účet se během synchronizace změnil');
    const result=op.kind==='update'
     ?await supabase.rpc('update_completed_workout',{p_workout:op.workout,p_expected_revision:op.baseRevision})
     :await supabase.rpc('delete_completed_workout',{p_id:op.id,p_expected_revision:op.baseRevision});
    if(result.error){issues.push(`Trénink ${op.id}: ${result.error.message}`);continue;}
    const revision=Number(result.data);if(!Number.isSafeInteger(revision))throw Error('RPC vrátila neplatnou revizi');
    if(await acknowledgeWorkoutChange(op,revision))confirmed++;
   }
   const local=(await loadAll()).workouts.filter(w=>Boolean(w.finishedAt));
   const byLocal=new Map(local.map(w=>[w.id,w]));
   const db=await getUserDB();const removed:string[]=[],changed:Workout[]=[],downloaded:Workout[]=[];
   for(const row of remote){
    if(!row.deleted_at||queuedIds.has(row.id)||!byLocal.has(row.id))continue;
    const tx=db.transaction(['workouts','workout_outbox','workout_sync_meta'],'readwrite');
    if(!await tx.objectStore('workout_outbox').get(row.id)){
     await tx.objectStore('workouts').delete(row.id);
     await tx.objectStore('workout_sync_meta').put({id:row.id,revision:row.revision,signature:'',deleted:true});removed.push(row.id);
    }
    await tx.done;
   }
   for(const cloud of cloudWorkouts){
    if(queuedIds.has(cloud.id))continue;
    const localWorkout=byLocal.get(cloud.id),row=remoteMap.get(cloud.id)!;
    if(!localWorkout){
     if(!(await db.get('workout_outbox',cloud.id))){await putWorkout(cloud);downloaded.push(cloud);await rememberWorkoutSnapshot({id:cloud.id,revision:row.revision,signature:workoutSignature(cloud),deleted:false});}
     continue;
    }
    if(workoutSignature(localWorkout)===workoutSignature(cloud)){
     await rememberWorkoutSnapshot({id:cloud.id,revision:row.revision,signature:workoutSignature(cloud),deleted:false});continue;
    }
    const snapshot=await getWorkoutSnapshot(cloud.id);
    if(!snapshot||snapshot.deleted||snapshot.signature!==workoutSignature(localWorkout)){
     issues.push(`Trénink ${cloud.id}: rozdílná lokální data, cloud nebyl přepsán.`);continue;
    }
    const tx=db.transaction(['workouts','workout_outbox','workout_sync_meta'],'readwrite');
    if(!await tx.objectStore('workout_outbox').get(cloud.id)){
     await tx.objectStore('workouts').put(cloud);
     await tx.objectStore('workout_sync_meta').put({id:cloud.id,revision:row.revision,signature:workoutSignature(cloud),deleted:false});changed.push(cloud);
    }
    await tx.done;
   }
   const latest=(await loadAll()).workouts.filter(w=>!!w.finishedAt);
   for(const w of latest.filter(w=>!remoteMap.has(w.id)&&!queuedIds.has(w.id))){
    const {data,error}=await supabase.rpc('save_completed_workout',{p_workout:w});
    if(error){issues.push(`Trénink ${w.id}: ${error.message}`);continue;}
    if(data!==w.id)throw Error('RPC vrátila jiné ID');uploaded++;
   }
   const {data:{user:now},error:checkError}=await supabase.auth.getUser();if(checkError||now?.id!==uid)throw Error('Účet se během synchronizace změnil');
   if(alive.current){
    if(downloaded.length)callbacks.current.onImported(downloaded);
    if(changed.length)callbacks.current.onUpdated(changed);
    if(removed.length)callbacks.current.onRemoved(removed);
    setStatus(`✓ Tréninky: nové ↑${uploaded}, ↓${downloaded.length}, úpravy ${confirmed+changed.length}, odstranění ${removed.length}. Čekající: ${(await pendingWorkoutChanges()).length}.${issues.length?' ⚠️ '+issues.join(' | '):''}`);
   }
  }catch(e){if(alive.current)setStatus(`Synchronizace selhala: ${e instanceof Error?e.message:String(e)}. Lokální data se nemažou.`)}finally{running.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;const timer=window.setInterval(()=>void sync(),30000);const reconnect=()=>void sync();window.addEventListener('online',reconnect);window.addEventListener('focus',reconnect);void sync();return()=>{alive.current=false;window.clearInterval(timer);window.removeEventListener('online',reconnect);window.removeEventListener('focus',reconnect)}},[]);
 if(!visible)return null;
 return <section className="card"><h2>☁️ Synchronizace historie DEV</h2><p role="status">{busy?'Synchronizuji…':status}</p><button className="outline" disabled={busy} onClick={()=>void sync()}>Synchronizovat nyní</button></section>;
}
