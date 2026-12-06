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
export async function readLocal(){
 const db=await open();
 return new Promise<unknown>((resolve,reject)=>{
  const tx=db.transaction('workspace','readonly'),req=tx.objectStore('workspace').get('current');
  tx.oncomplete=()=>resolve(req.result);
  tx.onerror=()=>reject(tx.error);
  tx.onabort=()=>reject(tx.error);
 });
}
export async function writeLocal(value:unknown){
 const db=await open();
 return new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('workspace','readwrite');
  tx.objectStore('workspace').put(value,'current');
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
  tx.onabort=()=>reject(tx.error);
 });
}
