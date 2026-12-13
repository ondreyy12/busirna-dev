import type {TrainingPlan} from './db';
import {getUserDB} from './userDb';

export type PlanChange = {id:string;kind:'update'|'delete';baseRevision:number|null;createdAt:string;plan?:TrainingPlan};
export type PlanSnapshot = {id:string;revision:number;name:string;exerciseIds:string[];deleted:boolean};

export async function planPending():Promise<PlanChange[]> {
  return await (await getUserDB()).getAll('plan_outbox') as PlanChange[];
}
export async function rememberPlanSnapshot(s:PlanSnapshot):Promise<void> {
  await (await getUserDB()).put('plan_sync_meta',s);
}
export async function finishPlanChange(id:string):Promise<void> {
  await (await getUserDB()).delete('plan_outbox',id);
}
export async function stagePlanUpdate(plan:TrainingPlan):Promise<void> {
  const db=await getUserDB();
  const tx=db.transaction(['plans','plan_outbox','plan_sync_meta'],'readwrite');
  const previous=await tx.objectStore('plan_outbox').get(plan.id) as PlanChange|undefined;
  if(previous?.kind==='delete') throw Error('Plán již čeká na odstranění.');
  const snap=await tx.objectStore('plan_sync_meta').get(plan.id) as PlanSnapshot|undefined;
  const op:PlanChange={id:plan.id,kind:'update',plan,baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
  await tx.objectStore('plans').put(plan);
  await tx.objectStore('plan_outbox').put(op);
  await tx.done;
}
export async function stagePlanDelete(id:string):Promise<void> {
  const db=await getUserDB();
  const tx=db.transaction(['plan_outbox','plan_sync_meta'],'readwrite');
  const previous=await tx.objectStore('plan_outbox').get(id) as PlanChange|undefined;
  const snap=await tx.objectStore('plan_sync_meta').get(id) as PlanSnapshot|undefined;
  const op:PlanChange={id,kind:'delete',baseRevision:previous?.baseRevision??snap?.revision??null,createdAt:previous?.createdAt??new Date().toISOString()};
  await tx.objectStore('plan_outbox').put(op);
  await tx.done;
}
// Atomically acknowledge only the exact queued operation, never a newer edit.
export async function completePlanSync(change:PlanChange,revision:number):Promise<boolean> {
  const db=await getUserDB();
  const tx=db.transaction(['plans','plan_outbox','plan_sync_meta'],'readwrite');
  const outbox=tx.objectStore('plan_outbox');
  const current=await outbox.get(change.id) as PlanChange|undefined;
  if(!current || JSON.stringify(current)!==JSON.stringify(change)) {
    await tx.done;
    return false;
  }
  if(change.kind==='delete') await tx.objectStore('plans').delete(change.id);
  const snapshot:PlanSnapshot={
    id:change.id,revision,
    name:change.plan?.name??'',exerciseIds:change.plan?.exerciseIds??[],
    deleted:change.kind==='delete'
  };
  await tx.objectStore('plan_sync_meta').put(snapshot);
  await outbox.delete(change.id);
  await tx.done;
  return true;
}
