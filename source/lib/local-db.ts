const DB_NAME='tanmu-public-local-v1';
let opening:Promise<IDBDatabase>|undefined;
function open(){
 if(!opening)opening=new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open(DB_NAME,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('workspace');
  req.onerror=()=>{opening=undefined;reject(req.error)};
  req.onblocked=()=>{opening=undefined;reject(Error('別のタブを閉じて再読み込みしてください'))};
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=undefined};resolve(db)};
 });
 return opening;
}

// Historical records are immutable. Reuse the compressed bytes while editing today's roster.
const compressed=new WeakMap<object,ArrayBuffer>();
type Records=unknown[]|{encoding:'gzip';data:ArrayBuffer};
type StoredWorkspace={teams:{annual?:{records:Records}}[]};
async function mapRecords(value:unknown,convert:(records:Records)=>Promise<Records>){
 const w=value as StoredWorkspace;
 if(!Array.isArray(w?.teams))return value;
 const teams=await Promise.all(w.teams.map(async team=>{
  if(!team?.annual?.records)return team;
  const records=await convert(team.annual.records);
  return {...team,annual:{...team.annual,records}};
 }));
 return {...w,teams};
}
export function packHistory(value:unknown){
 return mapRecords(value,async records=>{
  if(!Array.isArray(records)||records.length<10||
    typeof CompressionStream==='undefined'||typeof DecompressionStream==='undefined')return records;
  let data=compressed.get(records);
  if(!data){
   const source=new Blob([JSON.stringify(records)]);
   data=await new Response(source.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
   compressed.set(records,data);
  }
  return {encoding:'gzip',data};
 });
}
export function unpackHistory(value:unknown){
 return mapRecords(value,async records=>{
  if(Array.isArray(records)||records.encoding!=='gzip')return records;
  const stream=new Blob([records.data]).stream().pipeThrough(new DecompressionStream('gzip'));
  const decoded=await new Response(stream).json();
  if(!Array.isArray(decoded))throw Error('年度記録を展開できません。');
  compressed.set(decoded,records.data);
  return decoded;
 });
}

let version:string|undefined;
export async function readLocal(key:'current'|'beforeRestore'='current'){
 const db=await open();
 const raw=await new Promise<unknown>((resolve,reject)=>{
  const tx=db.transaction('workspace','readonly');
  const store=tx.objectStore('workspace');
  const req=store.get(key);
  const stamp=store.get('revision');
  tx.oncomplete=()=>{
   if(key==='current')version=stamp.result;
   resolve(req.result);
  };
  tx.onabort=()=>reject(tx.error);
 });
 return unpackHistory(raw);
}
export async function lastRestoreTime():Promise<number|undefined>{
 const db=await open();
 return new Promise((resolve,reject)=>{
  const req=db.transaction('workspace').objectStore('workspace').get('restoreTime');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}

// Commit both copies together. A failed write leaves the old data and rollback point intact.
export async function writeLocal(value:unknown,backup?:{previous:unknown;time:number}|{recovery:true}){
 const db=await open();
 const current=await packHistory(value);
 const previous=backup&&'previous' in backup?await packHistory(backup.previous):undefined;
 const stamp=crypto.randomUUID();
 return new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('workspace','readwrite');
  const store=tx.objectStore('workspace');
  const check=store.get('revision');
  let failure:unknown;
  tx.oncomplete=()=>{version=stamp;resolve()};
  tx.onabort=()=>reject(failure??tx.error);
  check.onsuccess=()=>{
   try{
    if(check.result!==version)throw Error('別のタブで更新されています。再読み込みしてください。');
    if(backup&&'recovery' in backup){
     const old=store.get('current');
     old.onsuccess=()=>{
      if(old.result!==undefined)store.put(old.result,'damagedBeforeRestore');
     };
    }else if(backup){
     store.put(previous,'beforeRestore');
     store.put(backup.time,'restoreTime');
    }
    store.put(current,'current');
    store.put(stamp,'revision');
   }catch(error){failure=error;tx.abort()}
  };
 });
}
