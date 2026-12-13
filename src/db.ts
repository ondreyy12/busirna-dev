import type {Exercise,Workout} from './types';
import {getUserDB} from './userDb';
export async function loadAll(){const d=await getUserDB();return {exercises:await d.getAll('exercises') as Exercise[],workouts:await d.getAll('workouts') as Workout[]}}
export async function putExercise(x:Exercise){await(await getUserDB()).put('exercises',x)}
export async function putWorkout(x:Workout){await(await getUserDB()).put('workouts',x)}
export async function deleteWorkout(id:string){await(await getUserDB()).delete('workouts',id)}
export type TrainingPlan={id:string;name:string;exerciseIds:string[]};
export async function getPlans():Promise<TrainingPlan[]>{return await(await getUserDB()).getAll('plans') as TrainingPlan[]}
export async function putPlan(p:TrainingPlan){await(await getUserDB()).put('plans',p)}
export async function removePlan(id:string){await(await getUserDB()).delete('plans',id)}
