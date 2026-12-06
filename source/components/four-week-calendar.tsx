'use client';

import type {ReactNode} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {dateFromDay,isoDay} from '../lib/roster-dates';

type Props={
 start:number;
 onNavigate:(start:number)=>void;
 title:string;
 min?:number;
 max?:number;
 renderDay:(day:number,label:string,weekday:number)=>ReactNode;
};

export default function FourWeekCalendar({start,onNavigate,title,min=-Infinity,max=Infinity,renderDay}:Props){
 const end=start+27;
 const firstWeekday=dateFromDay(start).getUTCDay();
 return <>
  <div className="calendar-month">
   <button type="button" className="icon-btn" aria-label={title+'：前の4週間'} disabled={start<=min} onClick={()=>onNavigate(start-28)}><ChevronLeft size={18}/></button>
   <strong aria-live="polite">{isoDay(start).replaceAll('-','/')} 〜 {isoDay(end).replaceAll('-','/')}</strong>
   <button type="button" className="icon-btn" aria-label={title+'：次の4週間'} disabled={end>=max} onClick={()=>onNavigate(start+28)}><ChevronRight size={18}/></button>
  </div>
  <div className="calendar-weekdays" aria-hidden="true">{Array.from({length:7},(_,i)=>{
   const weekday=(firstWeekday+i)%7;
   return <span key={weekday} className={weekday===0?'calendar-sunday':weekday===6?'calendar-saturday':''}>{'日月火水木金土'[weekday]}</span>;
  })}</div>
  <div className="calendar-days">{Array.from({length:28},(_,i)=>{
   const day=start+i,date=dateFromDay(day);
   const label=i===0||date.getUTCDate()===1?(date.getUTCMonth()+1)+'/'+date.getUTCDate():String(date.getUTCDate());
   return renderDay(day,label,date.getUTCDay());
  })}</div>
 </>;
}
