import {useState} from 'react';
import {supabase} from './supabase';

type CloudPlan={id:string;user_id:string;name:string};
type PlanExercise={exercise_id:string;position:number};

export default function PlanCloudTest(){
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('Test ještě nebyl spuštěn.');
  const [createdId,setCreatedId]=useState<string|null>(null);

  async function runTest(){
    if(busy)return;
    setBusy(true);setMessage('Ověřuji Supabase Auth a ukládám testovací plán…');
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error('Uživatel není přihlášen.');
      const id=crypto.randomUUID();
      const name='TEST CLOUD PLAN '+id.slice(0,8);
      const exerciseIds=['base-0','base-6','base-11'];
      const {data:returnedId,error:rpcError}=await supabase.rpc('create_training_plan',{
        p_id:id,p_name:name,p_exercise_ids:exerciseIds
      });
      if(rpcError)throw rpcError;
      if(returnedId!==id)throw new Error('RPC vrátila jiné ID plánu.');
      setCreatedId(id);
      const [planResult,exerciseResult]=await Promise.all([
        supabase.from('training_plans').select('id,user_id,name').eq('id',id).eq('user_id',user.id),
        supabase.from('training_plan_exercises').select('exercise_id,position').eq('plan_id',id).order('position')
      ]);
      if(planResult.error)throw planResult.error;
      if(exerciseResult.error)throw exerciseResult.error;
      const plans=(planResult.data||[]) as CloudPlan[];
      const rows=(exerciseResult.data||[]) as PlanExercise[];
      if(plans.length!==1||plans[0].name!==name||rows.length!==exerciseIds.length||
        !rows.every((row,i)=>row.exercise_id===exerciseIds[i]&&row.position===i)){
        throw new Error('Plán byl vytvořen, ale ověření názvu nebo pořadí cviků selhalo.');
      }
      // Druhé volání se stejným UUID musí být odmítnuto a nesmí změnit existující plán.
      const {error:duplicateError}=await supabase.rpc('create_training_plan',{
        p_id:id,p_name:name,p_exercise_ids:exerciseIds
      });
      if(!duplicateError)throw new Error('Duplicitní RPC nebylo odmítnuto.');
      setMessage('✓ Test prošel: 1 plán, 3 cviky ve správném pořadí; duplicitní vložení odmítnuto.');
    }catch(e){
      setMessage('⚠️ '+(e instanceof Error?e.message:JSON.stringify(e))+' Testovací záznam případně zůstává v Supabase.');
    }finally{setBusy(false)}
  }

  return <section className="card">
    <h2>☁️ Test cloudového plánu (DEV)</h2>
    <p className="muted">Vytvoří nový syntetický plán v Supabase, ověří název, pořadí tří cviků a odmítnutí duplicity. Lokální plány nemění.</p>
    <button className="outline" type="button" disabled={busy} onClick={()=>void runTest()}>{busy?'Testuji…':'Vytvořit testovací plán'}</button>
    <p role="status">{message}</p>
    {createdId&&<p className="muted">ID testovacího plánu: {createdId}</p>}
  </section>;
}
