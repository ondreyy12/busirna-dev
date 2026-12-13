import {useState} from 'react';
import {supabase} from './supabase';

export default function PlanDeleteTest(){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('Test ještě nebyl spuštěn.');
 async function test(){
  if(busy)return;setBusy(true);setMessage('Testuji soft delete plánu…');
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();
   if(authError)throw authError;if(!user)throw Error('Uživatel není přihlášen.');
   const id=crypto.randomUUID();
   const {data:created,error:createError}=await supabase.rpc('create_training_plan',{
    p_id:id,p_name:'TEST DELETE '+id.slice(0,8),p_exercise_ids:['base-0','base-6']
   });
   if(createError)throw createError;if(created!==id)throw Error('Vytvoření vrátilo jiné ID.');
   const {data:before,error:readError}=await supabase.from('training_plans')
    .select('revision,deleted_at').eq('id',id).eq('user_id',user.id).single();
   if(readError)throw readError;
   const revision=Number(before.revision);
   if(before.deleted_at)throw Error('Nový plán je již označen jako smazaný.');
   const {data:next,error:deleteError}=await supabase.rpc('delete_training_plan',{
    p_id:id,p_expected_revision:revision
   });
   if(deleteError)throw deleteError;
   if(Number(next)!==revision+1)throw Error('Revize se nezvýšila přesně o 1.');
   const {error:staleError}=await supabase.rpc('delete_training_plan',{
    p_id:id,p_expected_revision:revision
   });
   if(!staleError)throw Error('Opakované odstranění nebylo odmítnuto.');
   const {data:after,error:verifyError}=await supabase.from('training_plans')
    .select('revision,deleted_at').eq('id',id).eq('user_id',user.id).single();
   if(verifyError)throw verifyError;
   if(!after.deleted_at||Number(after.revision)!==revision+1)throw Error('Kontrola soft delete nesouhlasí.');
   setMessage('✓ Test prošel: soft delete funguje, revize se zvýšila a opakované odstranění bylo odmítnuto.');
  }catch(e){setMessage('⚠️ '+(e instanceof Error?e.message:JSON.stringify(e))+' Testovací plán může zůstat v Supabase.');}
  finally{setBusy(false)}
 }
 return <section className="card"><h2>☁️ Test odstranění plánu (DEV)</h2>
  <p className="muted">Vytvoří nový syntetický cloudový plán, označí jej jako smazaný a ověří ochranu proti opakovanému odstranění. Lokální plány nemění.</p>
  <button type="button" className="outline" disabled={busy} onClick={()=>void test()}>{busy?'Testuji…':'Otestovat soft delete plánu'}</button>
  <p role="status">{message}</p>
 </section>;
}
