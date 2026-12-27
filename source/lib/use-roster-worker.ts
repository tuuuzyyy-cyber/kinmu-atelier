'use client';
import {useRef,useEffect} from 'react';
export function useRosterWorker(setBusy:(busy:boolean)=>void){
 const worker=useRef<Worker|null>(null);
 const workerDeadline=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{worker.current?.terminate();if(workerDeadline.current!==null)clearTimeout(workerDeadline.current);},[]);
 function releaseWorker(){
  worker.current?.terminate();worker.current=null;
  if(workerDeadline.current!==null)clearTimeout(workerDeadline.current);
  workerDeadline.current=null;setBusy(false);
 }
 return {worker,workerDeadline,releaseWorker};
}
