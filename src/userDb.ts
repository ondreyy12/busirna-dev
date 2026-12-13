import {openDB} from 'idb';
let activeUserId:string|null=null;
export function setActiveUserId(id:string|null){activeUserId=id}
export function userStorageKey(key:string){if(!activeUserId)throw Error('Uživatel není přihlášen');return `${key}:${activeUserId}`}
export function getUserDB(){
 if(!activeUserId||!/^[0-9a-f-]{36}$/i.test(activeUserId))throw Error('Uživatel není přihlášen');
 return openDB(`busirna-dev-user-${activeUserId}`,5,{upgrade(db){
  for(const name of ['exercises','workouts','goals','plans','outbox','sync_meta','plan_outbox','plan_sync_meta','workout_outbox','workout_sync_meta'])
   if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:'id'});
 }});
}
