import type {TrainingPlan} from './db';
import {getUserDB} from './userDb';
export type PlanChange={id:string;kind:'update'|'delete';baseRevision:number|null;createdAt:string;plan?:TrainingPlan};
export type PlanSnapshot={id:string;revision:number;name:string;exerciseIds:string[];deleted:boolean};
export async function planPending():Promise<PlanChange[]>{return (await(await getUserDB()).getAll('plan_outbox')) as PlanChange[]}
export async function rememberPlanSnapshot(s:PlanSnapshot){await(await getUserDB()).put('plan_sync_meta',s)}
export async function finishPlanChange(id:string){await(await getUserDB()).delete('plan_outbox',id)}
export async function stagePlanUpdate(plan:TrainingPlan){
 const db=await getUserDB();const tx=db.transaction(['plans','plan_outbox','plan_sync_meta'],'readwrite');
 const previous=await tx.objectStore('plan_outbox').get(plan.id) as PlanChange|undefined;
 if(previous?.kind==='delete')throw Error('Plán již čeká na odstranění.');
 const snap=await tx.objectStore('plan_sync_meta').get(plan.id) as PlanSnapshot|undefined;
 const op:PlanChange={id:plan.id,kind:'update',plan,baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
 await tx.objectStore('plans').put(plan);await tx.objectStore('plan_outbox').put(op);await tx.done;
}
export async function stagePlanDelete(id:string){
 const db=await getUserDB();const tx=db.transaction(['plan_outbox','plan_sync_meta'],'readwrite');
 const previous=await tx.objectStore('plan_outbox').get(id) as PlanChange|undefined;
 const snap=await tx.objectStore('plan_sync_meta').get(id) as PlanSnapshot|undefined;
 const op:PlanChange={id,kind:'delete',baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
 await tx.objectStore('plan_outbox').put(op);await tx.done;
}
