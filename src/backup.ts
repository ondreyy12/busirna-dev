import {openDB} from 'idb';
import type {Exercise,Workout} from './types';
type Goal={id:string;exerciseId:string;targetKg:number;accepted:boolean;createdAt?:string;source?:string};
type Backup={format:string;version:number;createdAt:string;exercises:Exercise[];workouts:Workout[];goals:Goal[];plans?:{id:string;name:string;exerciseIds:string[]}[]};
const db=openDB('busirna-dev',2,{upgrade(d){for(const n of ['exercises','workouts','goals','plans'])if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:'id'});}});
export async function exportBackup():Promise<Backup>{const d=await db;return {format:'busirna',version:1,createdAt:new Date().toISOString(),exercises:await d.getAll('exercises'),workouts:await d.getAll('workouts'),goals:await d.getAll('goals'),plans:await d.getAll('plans')}}
export async function importBackup(raw:unknown):Promise<void>{
 if(!raw||typeof raw!=='object')throw Error('Neplatná záloha');
 const b=raw as Record<string,unknown>;
 if(!Array.isArray(b.exercises)||!Array.isArray(b.workouts)||!Array.isArray(b.goals))throw Error('Chybí seznamy cviků, tréninků nebo cílů');
 const isId=(v:unknown):v is Record<string,unknown> & {id:string}=>!!v&&typeof v==='object'&&typeof (v as {id?:unknown}).id==='string';
 if(b.plans!==undefined&&(!Array.isArray(b.plans)||!b.plans.every(x=>isId(x)&&typeof x.name==='string'&&Array.isArray(x.exerciseIds)&&x.exerciseIds.every((id:unknown)=>typeof id==='string'))))throw Error('Nesprávné tréninkové plány');
   if(!b.exercises.every(x=>isId(x)&&typeof x.name==='string'&&typeof x.muscleGroup==='string')||!b.workouts.every(x=>isId(x)&&typeof x.startedAt==='string'&&Array.isArray(x.exercises)&&x.exercises.every((e:unknown)=>isId(e)&&typeof (e as {exerciseId?:unknown}).exerciseId==='string'&&Array.isArray((e as {sets?:unknown}).sets)))||!b.goals.every(isId))throw Error('Nesprávná struktura zálohy');
 const d=await db;const tx=d.transaction(['exercises','workouts','goals','plans'],'readwrite');
 for(const n of ['exercises','workouts','goals','plans'] as const){const store=tx.objectStore(n);if(n==='plans'&&!Array.isArray(b.plans))continue;await store.clear();for(const row of b[n] as {id:string}[])await store.put(row)}await tx.done;
}
