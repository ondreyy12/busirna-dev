import {openDB} from 'idb';
let activeUserId: string | null = null;
export function setActiveUserId(id: string | null) { activeUserId = id; }
export function userStorageKey(key: string) {
 if (!activeUserId) throw new Error('Uživatel není přihlášen');
 return `${key}:${activeUserId}`;
}
export function getUserDB() {
 if (!activeUserId || !/^[0-9a-f-]{36}$/i.test(activeUserId)) throw new Error('Uživatel není přihlášen');
 // Vlastní IndexedDB pro každé Supabase User ID; legacy busirna-dev se nikdy neotevírá.
 return openDB(`busirna-dev-user-${activeUserId}`, 2, { upgrade(db) {
   for (const name of ['exercises','workouts','goals','plans'])
     if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath:'id' });
 } });
}
