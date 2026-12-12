import {openDB} from 'idb';import type {Exercise,Workout} from './types';
const db=openDB('busirna-dev',1,{upgrade(d){for(const n of ['exercises','workouts','goals'])if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:'id'});}});
export async function loadAll(){const d=await db;return {exercises:await d.getAll('exercises') as Exercise[],workouts:await d.getAll('workouts') as Workout[]}}
export async function putExercise(x:Exercise){await(await db).put('exercises',x)}
export async function putWorkout(x:Workout){await(await db).put('workouts',x)}
export async function deleteWorkout(id:string){await(await db).delete('workouts',id)}
