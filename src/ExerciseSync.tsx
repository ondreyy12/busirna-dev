import {useState} from 'react';
import {supabase} from './supabase';
import {loadAll,putExercise} from './db';
import type {Exercise} from './types';

type CloudRow={id:string;user_id:string;name:string;muscle_group:string;custom:boolean};
export default function ExerciseSync({onImported}:{onImported:(items:Exercise[])=>void}){
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('Zatím nesynchronizováno.');
 async function currentUser(){const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!data.user)throw new Error('Přihlas se znovu.');return data.user.id}
 async function cloudRows(userId:string){
  const all:CloudRow[]=[];for(let from=0;;from+=500){const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom').eq('user_id',userId).eq('custom',true).order('id').range(from,from+499);if(error)throw error;all.push(...(data||[]) as CloudRow[]);if(!data||data.length<500)break;}return all;
 }
 async function run(action:()=>Promise<string>){setBusy(true);try{setMessage(await action())}catch(e){setMessage(e instanceof Error?e.message:JSON.stringify(e))}finally{setBusy(false)}}
 const upload=()=>run(async()=>{
  const uid=await currentUser();const local=(await loadAll()).exercises.filter(e=>e.custom);const remote=await cloudRows(uid);const byId=new Map(remote.map(x=>[x.id,x]));
  const conflicts=local.filter(x=>{const y=byId.get(x.id);return y&&(y.name!==x.name||y.muscle_group!==x.muscleGroup||!y.custom)});
  if(conflicts.length)throw new Error(`Konflikt u ${conflicts.length} cviků. Cloud a lokální verze mají stejné ID, ale jiný obsah. Nic jsem nepřepsal.`);
  const fresh=local.filter(x=>!byId.has(x.id));if(!fresh.length)return 'Žádné nové lokální cviky k odeslání.';
  for(let i=0;i<fresh.length;i+=100){const rows=fresh.slice(i,i+100).map(x=>({id:x.id,user_id:uid,name:x.name,muscle_group:x.muscleGroup,custom:true}));const {error}=await supabase.from('exercises').insert(rows);if(error)throw error;}
  return `Do cloudu odesláno ${fresh.length} nových vlastních cviků.`;
 });
 const download=()=>run(async()=>{
  const uid=await currentUser();const remote=await cloudRows(uid);const local=(await loadAll()).exercises;const byId=new Map(local.map(x=>[x.id,x]));
  const conflicts=remote.filter(x=>{const y=byId.get(x.id);return y&&(y.name!==x.name||y.muscleGroup!==x.muscle_group||!y.custom)});
  if(conflicts.length)throw new Error(`Konflikt u ${conflicts.length} cviků. Nic jsem nepřepsal.`);
  const fresh=remote.filter(x=>!byId.has(x.id)).map(x=>({id:x.id,name:x.name,muscleGroup:x.muscle_group,custom:true}));
  for(const item of fresh)await putExercise(item);
  if(fresh.length)onImported(fresh);
  return `Staženo ${fresh.length} nových vlastních cviků. Původní cviky zachovány.`;
 });
 return <section className="card"><h2>☁️ Synchronizace vlastních cviků (TEST)</h2><p className="muted">Zatím ruční a nedestruktivní: přidává pouze chybějící cviky, konflikty zastaví. Nesynchronizuje změny názvů ani mazání. Výchozí cviky base-* zůstávají lokální.</p><button className="outline" disabled={busy} onClick={()=>void upload()}>⬆ Odeslat nové cviky</button><button className="outline" disabled={busy} onClick={()=>void download()}>⬇ Stáhnout nové cviky</button><p role="status">{busy?'Probíhá synchronizace…':message}</p></section>
}
