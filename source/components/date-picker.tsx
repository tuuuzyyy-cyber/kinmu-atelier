'use client';

import {useRef,useState} from 'react';
import {CalendarDays,X} from 'lucide-react';

import {isoDay as dateLabel} from '../lib/roster-dates';

import FourWeekCalendar from './four-week-calendar';

type Props={
 startNum:number;
 label:string;
 value:number;
 holidays:number[];
 onChange:(day:number)=>void;
 min?:number;
 max?:number;
 sundayOnly?:boolean;
};

export default function DatePicker({startNum,label,value,holidays,onChange,min=-Infinity,max=Infinity,sundayOnly=false}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [offset,setOffset]=useState(0);

 function open(){
  setOffset(0);
  dialog.current?.showModal();
 }

 return <>
  <button type="button" className="date-picker-trigger" aria-haspopup="dialog" aria-label={`${label} ${dateLabel(value)}`} onClick={open}>
   <span>{dateLabel(value).replaceAll('-','/')}</span><CalendarDays size={15} aria-hidden="true"/>
  </button>
  <dialog ref={dialog} className="date-picker-dialog" aria-label={label+'のカレンダー'} onClick={e=>{
   if(e.target===e.currentTarget)dialog.current?.close();
  }}>
   <div className="date-picker-panel">
    <div className="date-picker-heading">
     <strong>{label}</strong>
     <button type="button" className="icon-btn" aria-label="閉じる" onClick={()=>dialog.current?.close()}><X size={18}/></button>
    </div>
    <FourWeekCalendar start={startNum+offset} title={label} min={min} max={max} onNavigate={day=>setOffset(day-startNum)} renderDay={(day,text,weekday)=>{
      const sunday=weekday===0,holiday=holidays.includes(day),selected=day===value;
      return <button key={day} type="button" disabled={day<min||day>max||(sundayOnly&&!sunday)}
       aria-label={`${dateLabel(day)}${holiday?'（祝日）':sunday?'（日曜日）':''}`}
       aria-pressed={selected}
       className={[sunday||holiday?'calendar-holiday':'',selected?'calendar-selected':''].join(' ')}
       data-guide-commit onClick={()=>{dialog.current?.close();onChange(day);}}>{text}</button>;
    }}/>
   </div>
  </dialog>
 </>;
}
