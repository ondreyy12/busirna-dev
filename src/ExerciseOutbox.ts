import type {Exercise} from './types';
import {getUserDB} from './userDb';
export type DeleteOperation={id:string;kind:'delete';exerciseId:string;baseRevision:number|null;createdAt:string};
export type RenameOperation={id:string;kind:'rename';exerciseId:string;name:string;muscleGroup:string;baseRevision:number|null;createdAt:string};
export type CloudSnapshot={id:string;revision:number;name:string;muscleGroup:string;deleted:boolean};
export async function rememberCloudSnapshot(item:CloudSnapshot){const db=await getUserDB();await db.put('sync_meta',item)}
export async function pendingRenames():Promise<(RenameOperation|DeleteOperation)[]>{const db=await getUserDB();return (await db.getAll('outbox')) as (RenameOperation|DeleteOperation)[]}
export async function finishRename(id:string){const db=await getUserDB();await db.delete('outbox',id)}
// Jedna transakce: ulozeni cviku i pozadavku na synchronizaci.
export async function renameExerciseOffline(e:Exercise){
 const db=await getUserDB();const tx=db.transaction(['exercises','outbox','sync_meta'],'readwrite');
 const snap=await tx.objectStore('sync_meta').get(e.id) as CloudSnapshot|undefined;
 const previous=await tx.objectStore('outbox').get(e.id) as RenameOperation|DeleteOperation|undefined;
 const operation:RenameOperation={id:e.id,kind:'rename',exerciseId:e.id,name:e.name,muscleGroup:e.muscleGroup,baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
 await tx.objectStore('exercises').put(e);await tx.objectStore('outbox').put(operation);await tx.done;
}

// Atomic queue + local hiding metadata. Never deletes exercise records used by history.
export async function queueExerciseDelete(exerciseId:string){
 const db=await getUserDB();const tx=db.transaction(['outbox','sync_meta'],'readwrite');
 const snap=await tx.objectStore('sync_meta').get(exerciseId) as CloudSnapshot|undefined;
 const previous=await tx.objectStore('outbox').get(exerciseId) as RenameOperation|DeleteOperation|undefined;
 const op:DeleteOperation={id:exerciseId,kind:'delete',exerciseId,baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
 await tx.objectStore('outbox').put(op);await tx.done;
}
