'use client';
import {useEffect,useRef,useState} from 'react';
import {flexibleRestDisplay} from '../public/roster-rules.mjs';
import type {Config} from './staffing-input-rules';

import type {Roster} from '../lib/roster-types';
export type VerifiedRepair={cfg:Config;roster:Roster;label:string;count:number};

export default function RepairDiagnosis({cfg,preferred,onApply}:{onApply:(repair:VerifiedRepair)=>void;cfg:Config;preferred:{day:number;person:number}[]}){
 const [repairs,setRepairs]=useState<VerifiedRepair[]>([]);
 const worker=useRef<Worker|null>(null);
 const [message,setMessage]=useState('');
 const [running,setRunning]=useState(false);
 useEffect(()=>()=>{worker.current?.terminate();worker.current=null},[]);
 function finish(text:string){
  worker.current?.terminate();worker.current=null;setRunning(false);setMessage(text);
 }
 function start(){
  setRepairs([]);
  try{
   const w=new Worker(new URL('optimizer/diagnosis-worker.mjs', document.baseURI),{type:'module'});
   worker.current=w;setRunning(true);setMessage('原因を試算中…');
   w.onmessage=({data})=>{
    if(worker.current!==w)return;
    if(data.type==='progress'){setMessage(data.tested+'件目を試算中：'+data.label);return}
    setRepairs((data.repairs??[]).filter((r:VerifiedRepair)=>r.roster?.verified===true));
    finish(data.message+(data.tested?'（試算'+data.tested+'件、判定保留'+data.unknown+'件）':''));
   };
   w.onerror=()=>finish('診断を実行できませんでした。');
   w.postMessage({cfg,preferred});
  }catch{finish('診断を開始できませんでした。')}
 }
 return <div><button type="button" className="button secondary" onClick={running?()=>finish('診断を中止しました。'):start}>{running?'診断を中止':'原因を絞り込む'}</button><p role="status">{flexibleRestDisplay(message)||'年休の固定回数を確認し、回数固定や希望休・固定勤を見直すと成立するか試算します。'}</p>{repairs.map((repair,i)=><div key={i}><strong>案{i+1}（{repair.count}件変更）</strong><p>{flexibleRestDisplay(repair.label)}</p><button type="button" className="button primary" onClick={()=>onApply(repair)}>この案を反映</button></div>)}</div>;
}
