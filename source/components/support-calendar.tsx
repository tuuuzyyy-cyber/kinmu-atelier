'use client';

import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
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
 const [day,setDay]=useState<number|null>(null);
 const countField=useRef<HTMLSelectElement>(null);
 const dates=[...new Set(cfg.keep)].sort((a,b)=>a-b);
 const locked=day!==null&&!!cfg.rosterLocks?.[day]?.length;
 const count=day===null?0:supportTargetFor(cfg,day);
 const limit=cfg.staff.length;

 useEffect(()=>{
  if(day!==null)countField.current?.focus();
 },[day]);

 function updateCount(day:number,count:number){
  if(disabled||cfg.rosterLocks?.[day]?.length||!Number.isInteger(count)||count<0||count>limit)return;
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
 }

 return <DateListCalendar key={cfg.startNum} title="増区(補助)" hint="日付を選び、カレンダー下で補助の最低人数を変更します。"
   values={dates} holidays={cfg.hol} startNum={cfg.startNum} disabled={disabled} onSelectDay={setDay} inlineDay={day}
   selection={<>
    {day!==null&&<div className="support-count-panel">
     <label>
      <span>{isoDay(day).replaceAll('-','/')}の最低人数</span>
      <select ref={countField} value={count} disabled={disabled||locked} onChange={e=>updateCount(day,Number(e.target.value))}>
       <option value={0}>指定なし</option>
       {Array.from({length:limit},(_,i)=><option key={i+1} value={i+1}>{i+1}人</option>)}
       {count>limit&&<option value={count} disabled>{count}人（登録職員数を超えています）</option>}
      </select>
     </label>
     {locked&&<p className="fine muted">変更するには勤務表でこの日の固定を解除してください。</p>}
    </div>}
    <div className="reduction-list">
     <h4>登録済みの日付と人数</h4>
     {dates.length?<ul>{dates.map(date=>{
      const label=isoDay(date).replaceAll('-','/');
      const dateLocked=!!cfg.rosterLocks?.[date]?.length;
      return <li className="staffing-list-row" key={date}>
       <button type="button" className="reduction-entry" aria-pressed={day===date} disabled={disabled} onClick={()=>setDay(date)}>
        <time dateTime={isoDay(date)}>{label}</time>
        <span>{supportTargetFor(cfg,date)}人</span>
       </button>
       <button type="button" className="staffing-list-remove" aria-label={label+'の増区を削除'}
        title={dateLocked?'勤務表でこの日の固定を解除してください。':label+'の増区を削除'}
        disabled={disabled||dateLocked} onClick={()=>updateCount(date,0)}>
        <X aria-hidden="true" size={20}/>
       </button>
      </li>;
     })}</ul>:<p className="no-selected-dates">登録はありません</p>}
    </div>
   </>}/>;
}
