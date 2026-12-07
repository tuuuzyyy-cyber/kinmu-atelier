'use client';
import {useState,type ReactNode} from 'react';
import {CalendarDays,X} from 'lucide-react';
import {isoDay as dateText} from '../lib/roster-dates';
import FourWeekCalendar from './four-week-calendar';
type Props={title:string;hint:string;values:number[];holidays?:number[];startNum:number;disabled?:boolean}&(
 {onChange:(values:number[])=>void;onSelectDay?:never;selection?:never;inlineDay?:never}|
 {onChange?:never;onSelectDay:(day:number)=>void;selection:ReactNode;inlineDay?:number|null}
);
export default function DateListCalendar({title,hint,values,holidays,startNum,disabled,onChange,onSelectDay,selection,inlineDay}:Props){
 const [offset,setOffset]=useState(0);
 const selected=[...new Set(values)].sort((a,b)=>a-b);

 function toggle(n:number){onChange?.(values.includes(n)?values.filter(v=>v!==n):[...new Set([...values,n])].sort((a,b)=>a-b))}
 return <section className="date-list-calendar" aria-label={`${title}のカレンダー`}>
  <div className="date-list-title"><h3><CalendarDays size={16}/>{title}</h3><span>{selected.length}日選択</span></div>
  <p className="date-list-hint">{hint}</p>
  <FourWeekCalendar title={title} start={startNum+offset} onNavigate={day=>setOffset(day-startNum)} renderDay={(n,label,weekday)=>{
   const chosen=selected.includes(n),holiday=holidays?.includes(n);
   return <button type="button" key={n}
    aria-label={`${title} ${dateText(n)}${holiday?'（祝日）':''}`}
    disabled={disabled}
    aria-haspopup={onSelectDay&&inlineDay===undefined?'dialog':undefined}
    data-guide-commit={onSelectDay?undefined:true} aria-pressed={inlineDay!==undefined?inlineDay===n:onSelectDay?undefined:chosen}
    className={[chosen?'calendar-selected':'',holiday?'calendar-holiday':'',weekday===0?'calendar-sunday':weekday===6?'calendar-saturday':''].join(' ')}
    onClick={()=>onSelectDay?onSelectDay(n):toggle(n)}>{label}</button>;
  }}/>
  <div className="calendar-help">{!onSelectDay&&<span>日付をタップして選択・解除</span>}<button type="button" onClick={()=>setOffset(0)}>開始日の4週間へ</button></div>
  {onSelectDay?selection:<div className="selected-dates" aria-label={`${title}の選択日`}>{selected.length?selected.map(n=><span className="selected-date" key={n}><time dateTime={dateText(n)}>{dateText(n).replaceAll('-','/')}</time><button type="button" aria-label={`${title} ${dateText(n)}を解除`} onClick={()=>toggle(n)}><X size={13}/></button></span>):<span className="no-selected-dates">選択された日付はありません</span>}</div>}
 </section>
}
