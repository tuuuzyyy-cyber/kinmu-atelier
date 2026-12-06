'use client';

import {useRef,useState} from 'react';
import DateListCalendar from './date-list-calendar';
import type defaults from '../lib/defaults';
import {isoDay} from '../lib/roster-dates';
import {supportTargetFor} from '../public/roster-rules.mjs';

type Config=typeof defaults;

export default function SupportCalendar({cfg,disabled,onEdit}:{
 cfg:Config;
 disabled:boolean;
 onEdit:(update:(next:Config)=>void)=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [day,setDay]=useState(cfg.startNum);
 const [count,setCount]=useState(1);
 const dates=[...new Set(cfg.keep)].sort((a,b)=>a-b);
 const locked=!!cfg.rosterLocks?.[day]?.length;
 const limit=cfg.staff.length;
 const valid=count>=0&&count<=limit;

 function open(date:number){
  setDay(date);
  setCount(supportTargetFor(cfg,date)||1);
  dialog.current?.showModal();
 }

 function save(event:React.FormEvent){
  event.preventDefault();
  if(disabled||locked||!valid)return;
  onEdit(next=>{
   if(next.rosterLocks?.[day]?.length||count>next.staff.length)return;
   const counts={...next.keepSupportCounts};
   if(count===0){
    next.keep=next.keep.filter(date=>date!==day);
    delete counts[day];
   }else{
    next.keep=[...new Set([...next.keep,day])].sort((a,b)=>a-b);
    counts[day]=count;
   }
   next.keepSupportCounts=Object.keys(counts).length?counts:undefined;
  });
  dialog.current?.close();
 }

 return <>
  <DateListCalendar key={cfg.startNum} title="増区(補助)" hint="日付をタップして、残す補助の最低人数を指定します。"
   values={dates} holidays={cfg.hol} startNum={cfg.startNum} disabled={disabled} onSelectDay={open}
   selection={<div className="reduction-list">
    <h4>登録済みの日付と人数</h4>
    {dates.length?<ul>{dates.map(date=><li key={date}>
     <button type="button" className="reduction-entry" aria-haspopup="dialog" disabled={disabled} onClick={()=>open(date)}>
      <time dateTime={isoDay(date)}>{isoDay(date).replaceAll('-','/')}</time>
      <span>{supportTargetFor(cfg,date)}人</span>
     </button>
    </li>)}</ul>:<p className="no-selected-dates">登録はありません</p>}
   </div>}/>
  <dialog ref={dialog} className="date-picker-dialog reduction-dialog" aria-labelledby="support-dialog-title">
   <form className="date-picker-panel support-count-panel" onSubmit={save}>
    <h3 id="support-dialog-title">増区(補助)の人数</h3>
    <p>{isoDay(day).replaceAll('-','/')}</p>
    {locked&&<p>変更するには勤務表でこの日の固定を解除してください。</p>}
    <label>最低人数
     <select value={count} disabled={disabled||locked} onChange={e=>setCount(Number(e.target.value))}>
      <option value={0}>指定を解除</option>
      {Array.from({length:limit},(_,i)=><option key={i+1} value={i+1}>{i+1}人</option>)}
      {count>limit&&<option value={count} disabled>{count}人（登録職員数を超えています）</option>}
     </select>
    </label>
    <div className="reduction-actions">
     <button type="button" className="button secondary" onClick={()=>dialog.current?.close()}>{locked?'閉じる':'キャンセル'}</button>
     <button data-guide-commit="support" type="submit" className="button primary" disabled={disabled||locked||!valid}>保存</button>
    </div>
   </form>
  </dialog>
 </>;
}
