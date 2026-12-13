import {useState} from 'react';
import {supabase} from './supabase';

type Check={workoutId:string;exercises:number;sets:number};
export default function WorkoutCloudTest(){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('Zatím neotestováno.');
 const [result,setResult]=useState<Check|null>(null);
 async function test(){
  if(busy)return;
  setBusy(true);setMessage('Ukládám testovací trénink…');setResult(null);
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError)throw authError;if(!user)throw Error('Nejsi přihlášen.');
   const workoutId=crypto.randomUUID();const exerciseBlockId=crypto.randomUUID();
   const set1=crypto.randomUUID();const set2=crypto.randomUUID();
   const startedAt=new Date(Date.now()-20*60*1000).toISOString();
   const finishedAt=new Date().toISOString();
   // Syntetický test: nečte ani nemění existující IndexedDB tréninky.
   const workout={id:workoutId,startedAt,finishedAt,note:'TEST CLOUD RPC - syntetický záznam',exercises:[{id:exerciseBlockId,exerciseId:'base-0',sets:[{id:set1,weightKg:40,reps:10,completed:true},{id:set2,weightKg:45,reps:8,completed:true}]}]};
   const {data:rpcId,error:rpcError}=await supabase.rpc('save_completed_workout',{p_workout:workout});
   if(rpcError)throw rpcError;
   if(rpcId!==workoutId)throw Error('RPC vrátila neočekávané ID tréninku.');
   const [w,e,s]=await Promise.all([
    supabase.from('workouts').select('id,user_id,notes').eq('id',workoutId).eq('user_id',user.id),
    supabase.from('workout_exercises').select('id,exercise_id,position').eq('workout_id',workoutId),
    supabase.from('workout_sets').select('id,workout_exercise_id,weight,reps,completed,position').eq('workout_id',workoutId)
   ]);
   if(w.error)throw w.error;if(e.error)throw e.error;if(s.error)throw s.error;
   const valid=w.data?.length===1&&w.data[0].notes===workout.note&&e.data?.length===1&&e.data[0].id===exerciseBlockId&&e.data[0].position===0&&s.data?.length===2&&s.data.every(x=>x.workout_exercise_id===exerciseBlockId&&x.completed)&&s.data.some(x=>x.weight===40&&x.reps===10&&x.position===0)&&s.data.some(x=>x.weight===45&&x.reps===8&&x.position===1);
   setResult({workoutId,exercises:e.data?.length??0,sets:s.data?.length??0});
   setMessage(valid?'✓ Test prošel. Trénink, cvik a obě série jsou uložené správně.':'⚠️ RPC vrátila úspěch, ale kontrola dat nesouhlasí.');
  }catch(error){setMessage(`Chyba: ${error instanceof Error?error.message:JSON.stringify(error)}`)}finally{setBusy(false)}
 }
 return <section className="card"><h2>☁️ Test ukládání tréninku (DEV)</h2><p className="muted">Vytvoří jeden syntetický dokončený trénink v Supabase. Nepřidává nic do lokální historie. Testovací cloudový záznam zůstane uložený pro kontrolu.</p><button className="outline" disabled={busy} onClick={()=>void test()}>{busy?'Testuji…':'Vytvořit testovací trénink'}</button><p role="status">{message}</p>{result&&<p className="muted">ID: {result.workoutId}<br/>Cviky: {result.exercises} · Série: {result.sets}</p>}</section>;
}
