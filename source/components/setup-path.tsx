'use client';
import {useState} from 'react';
import {ChevronDown,Check} from 'lucide-react';

export type Journey={done:number[];passed:number[];step:number;field:number;only:boolean};
export const fresh=():Journey=>({done:[],passed:[],step:0,field:0,only:false});
export const guideKey=(id:string)=>'atelier.guide.v2.'+id;
export function readGuide(id:string){
 const data=fresh();
 try{
  const raw=JSON.parse(localStorage.getItem(guideKey(id))||'null');
  const valid=(v:number)=>Number.isInteger(v)&&v>=0&&v<7;
  if(raw&&valid(raw.step)&&Number.isInteger(raw.field)&&raw.field>=0&&Array.isArray(raw.done)&&Array.isArray(raw.passed))
   return {data:{...data,step:raw.step,field:raw.field,done:raw.done.filter(valid),passed:raw.passed.filter(valid),only:!!raw.only},seen:true};
  const old=JSON.parse(localStorage.getItem('atelier.setup.v1.'+id)||'null');
  if(old){
   data.done=[0,1,2].filter(i=>old.mask&(1<<i));
   data.step=[0,1,2,3,4,5].find(i=>!(old.mask&(1<<i)))??5;
   return {data,seen:true};
  }
 }catch{}
 return {data,seen:false};
}
export default function SetupPath({steps,journey,current,skip,go,stop,menu=false}:{
 steps:{title:string}[];journey:Journey;current:number|null;skip:boolean;go:(i:number)=>void;stop:()=>void;menu?:boolean
}){
 const [open,toggle]=useState(true);
 return <section className="setup-path" aria-label="ナビの進捗">
 <div className="journey-top">
 <button type="button" className="setup-toggle" aria-expanded={open} onClick={()=>toggle(!open)}>
 <strong>{menu?'項目を選ぶ':'使い方ナビ'}</strong><span>確認済み {journey.done.length}/7</span><ChevronDown size={16}/></button>
 {!menu&&<button className="journey-stop" onClick={stop}>終了</button>}
 </div>
 {open&&<div className="setup-list">{steps.map(({title},i)=>{
 const checked=journey.done.includes(i);
 const status=current===i?'案内中':checked?'確認済み':i===3&&skip?'対象者なし':journey.passed.includes(i)?'パス済み':i===4||i===6?'任意':'未確認';
 return <button key={i} type="button" aria-current={current===i?'step':undefined} onClick={()=>go(i)}>
 <b>{checked?<Check size={14}/>:i+1}</b><span>{title}<small>{status}</small></span>
 </button>
 })}</div>}
 </section>
}
