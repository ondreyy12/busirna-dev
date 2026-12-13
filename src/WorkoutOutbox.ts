import type {Workout} from './types';
import {getUserDB} from './userDb';
export type WorkoutChange={id:string;kind:'update'|'delete';baseRevision:number|null;createdAt:string;workout?:Workout};
export type WorkoutSnapshot={id:string;revision:number;signature:string;deleted:boolean};
export const workoutSignature=(w:Workout)=>JSON.stringify({start:new Date(w.startedAt).getTime(),finish:w.finishedAt?new Date(w.finishedAt).getTime():null,note:w.note||'',exercises:w.exercises});
export async function pendingWorkoutChanges():Promise<WorkoutChange[]>{return await(await getUserDB()).getAll('workout_outbox') as WorkoutChange[];}
export async function getWorkoutSnapshot(id:string):Promise<WorkoutSnapshot|undefined>{return await(await getUserDB()).get('workout_sync_meta',id) as WorkoutSnapshot|undefined;}
export async function rememberWorkoutSnapshot(s:WorkoutSnapshot):Promise<void>{await(await getUserDB()).put('workout_sync_meta',s);}
export async function stageWorkoutUpdate(w:Workout):Promise<void>{
 const db=await getUserDB();const tx=db.transaction(['workouts','workout_outbox','workout_sync_meta'],'readwrite');
 const old=await tx.objectStore('workout_outbox').get(w.id) as WorkoutChange|undefined;
 if(old?.kind==='delete')throw Error('Trénink čeká na odstranění.');
 const snap=await tx.objectStore('workout_sync_meta').get(w.id) as WorkoutSnapshot|undefined;
 await tx.objectStore('workouts').put(w);
 await tx.objectStore('workout_outbox').put({id:w.id,kind:'update',workout:w,baseRevision:old?.baseRevision??snap?.revision??null,createdAt:old?.createdAt??new Date().toISOString()} as WorkoutChange);
 await tx.done;
}
export async function stageWorkoutDelete(id:string):Promise<void>{
 const db=await getUserDB();const tx=db.transaction(['workouts','workout_outbox','workout_sync_meta'],'readwrite');
 const old=await tx.objectStore('workout_outbox').get(id) as WorkoutChange|undefined;
 const snap=await tx.objectStore('workout_sync_meta').get(id) as WorkoutSnapshot|undefined;
 await tx.objectStore('workouts').delete(id);
 await tx.objectStore('workout_outbox').put({id,kind:'delete',baseRevision:old?.baseRevision??snap?.revision??null,createdAt:old?.createdAt??new Date().toISOString()} as WorkoutChange);
 await tx.done;
}
export async function acknowledgeWorkoutChange(op:WorkoutChange,revision:number):Promise<boolean>{
 const db=await getUserDB();const tx=db.transaction(['workouts','workout_outbox','workout_sync_meta'],'readwrite');
 const current=await tx.objectStore('workout_outbox').get(op.id) as WorkoutChange|undefined;
 if(!current||JSON.stringify(current)!==JSON.stringify(op)){await tx.done;return false;}
 await tx.objectStore('workout_sync_meta').put({id:op.id,revision,signature:op.workout?workoutSignature(op.workout):'',deleted:op.kind==='delete'} as WorkoutSnapshot);
 await tx.objectStore('workout_outbox').delete(op.id);await tx.done;return true;
}
