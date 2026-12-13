import {useState} from 'react';
import {supabase} from './supabase';
import type {Workout} from './types';

type Props={workouts:Workout[]};
export default function WorkoutHistoryUpload({workouts}:Props){
 const finished=workouts.filter(w=>Boolean(w.finishedAt)).sort((a,b)=>b.startedAt.localeCompare(a.startedAt));
 const [selected,setSelected]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useState('Vyber dokončený trénink.');
 async function upload(){
  if(busy)return;const w=finished.find(x=>x.id===selected);if(!w){setMessage('Nejdříve vyber trénink.');return}
  setBusy(true);setMessage('Kontroluji cloud…');
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!user)throw Error('Nejsi přihlášen.');
   const {data:existing,error:checkError}=await supabase.from('workouts').select('id').eq('user_id',user.id).eq('id',w.id).limit(1);
   if(checkError)throw checkError;
   if(existing?.length){setMessage('Tento trénink už v cloudu existuje. Nic se nepřepisovalo ani neduplikovalo.');return}
   if(!confirm('Odeslat vybraný dokončený trénink do Supabase? Lokální data zůstanou beze změny.')){setMessage('Odeslání zrušeno.');return}
   const {data:id,error:rpcError}=await supabase.rpc('save_completed_workout',{p_workout:w});
   if(rpcError)throw rpcError;if(id!==w.id)throw Error('Supabase vrátil neočekávané ID.');
   const [a,b,c]=await Promise.all([
    supabase.from('workouts').select('id,notes').eq('user_id',user.id).eq('id',w.id),
    supabase.from('workout_exercises').select('id,exercise_id,position').eq('workout_id',w.id),
    supabase.from('workout_sets').select('id,weight,reps,completed,workout_exercise_id,position').eq('workout_id',w.id)
   ]);
   if(a.error)throw a.error;if(b.error)throw b.error;if(c.error)throw c.error;
   const expectedSets=w.exercises.reduce((n,e)=>n+e.sets.length,0);
   const blocks=new Map(w.exercises.map((e,i)=>[e.id,{exerciseId:e.exerciseId,position:i}]));
   const sets=new Map(w.exercises.flatMap(e=>e.sets.map((s,i)=>[s.id,{...s,blockId:e.id,position:i}] as const)));
   const correct=a.data?.length===1&&a.data[0].notes===(w.note||'')&&b.data?.length===w.exercises.length&&c.data?.length===expectedSets&&b.data.every(x=>{const expected=blocks.get(x.id);return expected&&expected.exerciseId===x.exercise_id&&expected.position===x.position})&&c.data.every(x=>{const expected=sets.get(x.id);return expected&&expected.blockId===x.workout_exercise_id&&expected.position===x.position&&Number(x.weight)===expected.weightKg&&x.reps===expected.reps&&x.completed===expected.completed});
   setMessage(correct?`✓ Trénink odeslán a ověřen: ${w.exercises.length} cviků, ${expectedSets} sérií.`:'⚠️ Zápis proběhl, ale kontrola dat nesouhlasí. Neopakuj odeslání; zkontroluj cloudový záznam.');
  }catch(e){setMessage(`Chyba: ${e instanceof Error?e.message:JSON.stringify(e)}. Lokální historie zůstává beze změny.`)}finally{setBusy(false)}
 }
 return <section className="card"><h2>☁️ Ruční odeslání tréninku (DEV)</h2><p className="muted">Odešle pouze jeden vybraný dokončený trénink. Nikdy nepřepisuje existující cloudový trénink. Rozpracované tréninky se nenabízejí.</p><label>Dokončený trénink<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Vyber trénink</option>{finished.map(w=><option value={w.id} key={w.id}>{new Date(w.startedAt).toLocaleString('cs-CZ')} · {w.exercises.length} cviků</option>)}</select></label><button className="outline" disabled={!selected||busy} onClick={()=>void upload()}>{busy?'Odesílám…':'Odeslat vybraný trénink'}</button><p role="status">{message}</p></section>;
}
