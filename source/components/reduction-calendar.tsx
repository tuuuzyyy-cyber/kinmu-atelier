'use client';

import {useRef,useState} from 'react';
import {X} from 'lucide-react';
import DateListCalendar from './date-list-calendar';
import type defaults from '../lib/defaults';
import {dateFromDay,isoDay} from '../lib/roster-dates';
import {splitDutyAreas} from '../public/roster-rules.mjs';

type Config=typeof defaults;
type Props={
 cfg:Config;
 disabled:boolean;
 onEdit:(update:(next:Config)=>void)=>void;
};

function dateLabel(day:number){
 return isoDay(day).replaceAll('-','/')+'（'+'日月火水木金土'[dateFromDay(day).getUTCDay()]+'）';
}

export default function ReductionCalendar({cfg,disabled,onEdit}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [day,setDay]=useState(cfg.startNum);
 const [draft,setDraft]=useState<string[]>([]);
 const registered=new Map<number,Set<string>>();
 for(const row of cfg.keqRaw){
  const areas=registered.get(row.num)??new Set<string>();
  for(const area of splitDutyAreas(row.areas))areas.add(area);
  registered.set(row.num,areas);
 }
 const dates=[...registered.keys()].sort((a,b)=>a-b);
 const original=registered.get(day);
 const options=[...new Set([...cfg.duty.filter(Boolean),...(original??[])])];
 const locked=!!cfg.rosterLocks?.[day]?.length;

 function open(date:number){
  setDay(date);
  setDraft([...(registered.get(date)??[])]);
  dialog.current?.showModal();
 }

 function updateAreas(date:number,areas:string[]){
  if(disabled||cfg.rosterLocks?.[date]?.length)return;
  onEdit(next=>{
   if(next.rosterLocks?.[date]?.length)return;
   const index=next.keqRaw.findIndex(row=>row.num===date);
   const rowNumber=next.keqRaw[index]?.row??Math.max(0,...next.keqRaw.map(row=>Number(row.row)||0))+1;
   next.keqRaw=next.keqRaw.filter(row=>row.num!==date);
   if(areas.length)next.keqRaw.splice(index<0?next.keqRaw.length:index,0,{row:rowNumber,num:date,areas:areas.join('、')});
  });
 }

 function save(){
  updateAreas(day,draft);
  dialog.current?.close();
 }

 return <>
  <DateListCalendar key={cfg.startNum}
   title="欠区" hint="日付をタップして、その日に配置を取りやめる区を選びます。"
   values={dates} holidays={cfg.hol} startNum={cfg.startNum} disabled={disabled}
   onSelectDay={open}
   selection={<div className="reduction-list">
    <h4>登録済みの欠区</h4>
    {dates.length?<ul>{dates.map(date=>{
     const label=dateLabel(date);
     const areas=[...registered.get(date)!].join('、')||'担当区を確認';
     const dateLocked=!!cfg.rosterLocks?.[date]?.length;
     return <li className="staffing-list-row" key={date}>
      <button type="button" className="reduction-entry" aria-haspopup="dialog" disabled={disabled} onClick={()=>open(date)}>
       <time dateTime={isoDay(date)}>{label}</time>
       <span title={areas}>{areas}</span>
      </button>
      <button type="button" className="staffing-list-remove" aria-label={label+'の欠区を削除'}
       title={dateLocked?'勤務表でこの日の固定を解除してください。':label+'の欠区を削除'}
       disabled={disabled||dateLocked} onClick={()=>updateAreas(date,[])}>
       <X aria-hidden="true" size={20}/>
      </button>
     </li>;
    })}</ul>:<p className="no-selected-dates">登録はありません</p>}
   </div>}
  />
  <dialog ref={dialog} className="date-picker-dialog reduction-dialog" aria-labelledby="reduction-dialog-title">
   <div className="date-picker-panel">
    <div className="date-picker-heading"><h3 id="reduction-dialog-title">欠区の担当区を選択</h3></div>
    <p>{dateLabel(day)}</p>
    {locked?<p>勤務表を固定した日です。変更するには勤務表で固定を解除してください。</p>:
     <p>複数選択できます。登録済みの区はチェックを外すと解除できます。</p>}
    <div className="reduction-options">{options.map(area=><label key={area}>
     <input type="checkbox" checked={draft.includes(area)} disabled={disabled||locked}
      onChange={e=>setDraft(e.target.checked?[...draft,area]:draft.filter(value=>value!==area))}/>
     {area}
    </label>)}</div>
    <div className="reduction-actions">
     <button type="button" className="button secondary" onClick={()=>dialog.current?.close()}>{locked?'閉じる':'キャンセル'}</button>
     <button type="button" className="button primary" disabled={disabled||locked||(!draft.length&&!original)} data-guide-commit="reduction" onClick={save}>保存</button>
    </div>
   </div>
  </dialog>
 </>;
}
