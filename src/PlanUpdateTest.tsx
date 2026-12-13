import {useState} from 'react';
import {supabase} from './supabase';

export default function PlanUpdateTest(){
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('Test zatím nebyl spuštěn.');
  const [planId,setPlanId]=useState('');

  async function run(){
    if(busy)return;
    setBusy(true);setMessage('Testuji vytvoření a aktualizaci plánu…');
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error('Uživatel není přihlášen.');
      const id=crypto.randomUUID();
      setPlanId(id);
      const initial=['base-0','base-6'];
      const changed=['base-6','base-0','base-11'];
      const name='TEST RPC UPDATE '+id.slice(0,8);
      const {data:created,error:createError}=await supabase.rpc('create_training_plan',{
        p_id:id,p_name:name,p_exercise_ids:initial
      });
      if(createError)throw createError;
      if(created!==id)throw new Error('Vytvoření vrátilo jiné ID.');
      const {data:before,error:beforeError}=await supabase.from('training_plans')
        .select('revision').eq('id',id).eq('user_id',user.id).single();
      if(beforeError)throw beforeError;
      const revision=Number(before.revision);
      const {data:nextRevision,error:updateError}=await supabase.rpc('update_training_plan',{
        p_id:id,p_expected_revision:revision,p_name:name+' EDIT',p_exercise_ids:changed
      });
      if(updateError)throw updateError;
      if(Number(nextRevision)!==revision+1)throw new Error('Revize se nezvýšila přesně o 1.');
      const {error:staleError}=await supabase.rpc('update_training_plan',{
        p_id:id,p_expected_revision:revision,p_name:'NEPLATNA STARA VERZE',p_exercise_ids:initial
      });
      if(!staleError)throw new Error('Zastaralá revize nebyla odmítnuta.');
      const [p,e]=await Promise.all([
        supabase.from('training_plans').select('name,revision,deleted_at').eq('id',id).eq('user_id',user.id).single(),
        supabase.from('training_plan_exercises').select('exercise_id,position').eq('plan_id',id).order('position')
      ]);
      if(p.error)throw p.error;
      if(e.error)throw e.error;
      if(p.data.name!==name+' EDIT'||Number(p.data.revision)!==revision+1||p.data.deleted_at||
        e.data?.length!==changed.length||!e.data.every((row,i)=>row.exercise_id===changed[i]&&row.position===i)){
        throw new Error('Kontrola názvu, revize nebo pořadí cviků nesouhlasí.');
      }
      setMessage('✓ Test prošel: aktualizace je atomická, pořadí zachováno a zastaralá revize odmítnuta.');
    }catch(e){setMessage('⚠️ '+(e instanceof Error?e.message:JSON.stringify(e))+' Testovací plán může zůstat v Supabase.');}
    finally{setBusy(false);}
  }
  return <section className="card"><h2>☁️ Test aktualizace plánu (DEV)</h2>
    <p className="muted">Vytvoří nový syntetický cloudový plán, změní název a pořadí cviků a ověří odmítnutí zastaralé revize. Lokální plány nemění.</p>
    <button type="button" className="outline" disabled={busy} onClick={()=>void run()}>{busy?'Testuji…':'Otestovat aktualizaci plánu'}</button>
    <p role="status">{message}</p>{planId&&<small>Testovací ID: {planId}</small>}
  </section>;
}
