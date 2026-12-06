'use client';
import {useGuidePopup} from './use-guide-popup';

import {useEffect,useRef,useState} from 'react';
import {dateFromDay,isoDay} from '../lib/roster-dates';
import {FLEX_REST,scheduleCellTone,supportTargetFor} from '../public/roster-rules.mjs';
import type {Roster} from '../lib/roster-types';
import TableViewport from './table-viewport';
import {isStaffRest,staffingDay,type Config} from './staffing-input-rules';

export default function UnifiedInputTable({cfg,days,disabled,roster,initialDay,guide,onStaff,onDay}:{
 cfg:Config; days:number[]; disabled:boolean; roster?:Roster; initialDay?:number;
 guide?:{index:number;onNext:()=>void;onPass:()=>void};
 onStaff:(person:number,day:number)=>void; onDay:(day:number)=>void;
}){
 const [week,setWeek]=useState(()=>initialDay===undefined?0:Math.floor(days.indexOf(initialDay)/7)+1);
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 const target=useRef<HTMLButtonElement>(null);
 const guideIndex=guide?.index;
 useEffect(()=>{
  if(guideIndex===undefined||!target.current)return;
  target.current.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  positionPopup(target.current);
 },[guideIndex,week,positionPopup]);
 const weeks=Math.ceil(days.length/7);
 const dates=days.flatMap((day,j)=>{
  if(week>0&&week<=weeks&&Math.floor(j/7)!==week-1)return [];
  const date=dateFromDay(day),weekday=date.getUTCDay(),holiday=cfg.hol.includes(day);
  const {rows,excluded,locks,fixedByPerson}=staffingDay(cfg,day);
  const vacancy=rows.filter(({row})=>row.mode==='vacancy');
  const extras=rows.filter(({row})=>row.mode!=='vacancy');
  const support=supportTargetFor(cfg,day);
  return [{day,j,date,weekday,holiday,rows,excluded,locks,fixedByPerson,vacancy,extras,support}];
 });
 return <>
  <div className="unified-table-controls"><label>表示期間 <select aria-label="希望休・固定勤の表示期間" value={week<=weeks?week:0} onChange={e=>setWeek(Number(e.target.value))}>
   <option value={0}>全期間</option>{Array.from({length:weeks},(_,i)=><option value={i+1} key={i}>第{i+1}週</option>)}
  </select></label></div>
  {guide&&inDock(<aside ref={popupRef} className={popupClass} aria-label="希望休・固定勤のボタン案内">
   <div aria-live="polite"><strong>{guide.index===0?'日付ボタン':'職員のマス'}</strong>
   <p id="hope-guide-explanation">{guide.index===0?'日付を押すと、その日の増員を登録できます。':'職員名と日付が交わるマスを押すと、その人の希望休・固定勤・廃休・買上を指定できます。'}</p></div>
   <div className="guide-actions"><button type="button" className="button primary" disabled={disabled||!dates.length} onClick={()=>guide.index===0?onDay(dates[0].day):onStaff(0,dates[0].day)}>開いて説明を見る</button>
   <button type="button" className="button secondary" onClick={guide.onNext}>{guide.index===0&&cfg.staff.length?'次のボタンへ':'勤務表の作成へ'}</button>
   <button type="button" className="button secondary" onClick={guide.onPass}>この手順をパス</button></div>
  </aside>)}
  <TableViewport title="希望休・固定勤">
   <table className="hope-table unified-hope-table">
    <thead><tr><th scope="col" className="staff-col">職員名</th>{dates.map(({day,date,weekday,holiday,excluded,vacancy,extras,support,locks,rows,fixedByPerson})=>{
     const conflicts=rows.some(({row})=>row.dutyIndex!=null&&(excluded.has(cfg.duty[row.dutyIndex])||
      ((row.kind&&row.kind!=='指定なし'||row.mode!=='vacancy')&&fixedByPerson.includes(cfg.duty[row.dutyIndex]))||
      rows.filter(other=>other.row.dutyIndex===row.dutyIndex).length>1));
     const vacancyDuties=vacancy.map(({row})=>cfg.duty[row.dutyIndex??-1]).filter(Boolean);
     const added=extras.reduce((sum,{row})=>sum+Number(row.count),0);
     const excludedNames=Array.from(excluded);
     const excludedLabel=excluded.size===1?excludedNames[0]+'欠':'欠区 '+excluded.size+'件';
     const status=[
      added>0&&`増員${added}人`,
      vacancy.length>0&&`欠員${vacancy.length}件`,
      excluded.size>0&&excludedLabel,
      support>0&&`補助 最低${support}人`,
      locks.length>0&&'表固定',
      conflicts&&'要確認',
     ].filter((item):item is string=>typeof item==='string');
     const details=status.map(item=>item===excludedLabel?'欠区 '+excludedNames.join('・'):item).join('、')+(vacancyDuties.length?'（欠員の担当区：'+vacancyDuties.join('・')+'）':'');
     return <th key={day} scope="col" className={holiday||weekday===0?'date-red-col':''}>
      <button ref={guideIndex===0&&day===dates[0].day?target:undefined} aria-describedby={guideIndex===0&&day===dates[0].day?'hope-guide-explanation':undefined} className={'unified-date'+(guideIndex===0&&day===dates[0].day?' guide-field-active':'')} type="button" aria-haspopup="dialog" aria-label={isoDay(day)+'の増員設定'}
       title={details||undefined} disabled={disabled} onClick={()=>onDay(day)}>
       <time dateTime={isoDay(day)}>{date.getUTCMonth()+1}/{date.getUTCDate()}</time>
       <span className="unified-date-action">{holiday?'祝':'日月火水木金土'[weekday]} <b aria-hidden="true">増員</b></span>
       {status.length>0&&<span className="unified-date-status">
        {status.map(item=><span key={item} className={item===excludedLabel?'unified-excluded':item==='要確認'?'unified-conflict':undefined}>{item}</span>)}
       </span>}
      </button>
     </th>;
    })}</tr></thead>
    <tbody>{cfg.staff.map((staff,p)=><tr key={p}><th scope="row" className="staff-col"><b>{staff.name}</b></th>
     {dates.map(({day,j,weekday,holiday,rows,excluded,fixedByPerson,locks})=>{
      const saved=cfg.hope[p]?.[j]??'';
      const lock=locks.find(entry=>entry.name===staff.name);
      const named=rows.filter(({row})=>row.name?.trim()===staff.name.trim());
      const entry=named[0]?.row;
      const restEntry=entry&&isStaffRest(entry)?entry:undefined;
      const showFlexLabel=!restEntry&&saved===FLEX_REST;
      const requested=entry?.dutyIndex==null?'':cfg.duty[entry.dutyIndex]??'';
      const actual=roster?.values[p]?.[j]??'';
      const shown=restEntry?requested||(roster?.extraDutyCells?.[p+':'+j]&&cfg.duty.includes(actual)?actual:''):
       showFlexLabel?'おまかせ':saved||(entry?requested||'増員':'自動');
      const ordinary=entry&&(!entry.kind||entry.kind==='指定なし')&&entry.dutyIndex==null;
      const issue=named.length>1||(!!saved&&excluded.has(saved))||
       (!!entry&&!!saved&&!(ordinary&&(cfg.duty.includes(saved)||saved==='補助'))&&!(restEntry?.restSourceNum!==undefined&&restEntry.dutyIndex==null&&cfg.duty.includes(saved)))||
       (!!requested&&(excluded.has(requested)||!staff.ok[entry!.dutyIndex!]||fixedByPerson.some((value,i)=>i!==p&&value===requested)))||
       (!!saved&&cfg.duty.includes(saved)&&(fixedByPerson.some((value,i)=>i!==p&&value===saved)||
        rows.some(({row})=>row.dutyIndex===cfg.duty.indexOf(saved)&&(row.mode!=='vacancy'||(!!row.kind&&row.kind!=='指定なし')))));
      const tone=scheduleCellTone(saved,!!restEntry,!!entry);
      const label=staff.name+' '+isoDay(day)+' '+(restEntry?restEntry.kind+(shown?' '+shown:' 担当区は自動'):shown)+(issue?' 要確認':'')+(lock?' 表固定':'');
      return <td key={day} className={'hope-cell '+(holiday||weekday===0?'date-red-col':'')}>
       <button ref={guideIndex===1&&p===0&&day===dates[0].day?target:undefined} aria-describedby={guideIndex===1&&p===0&&day===dates[0].day?'hope-guide-explanation':undefined} type="button" className={(guideIndex===1&&p===0&&day===dates[0].day?'guide-field-active ':'')+'hope-input unified-hope-cell '+tone+(showFlexLabel?' hope-flex-label':'')+(issue?' unified-conflict':'')}
        aria-label={label} aria-haspopup="dialog" title={issue?'設定の重なりを確認':undefined}
        disabled={disabled} onClick={()=>onStaff(p,day)}>
        {restEntry?<><span>{restEntry.kind}</span><span>{shown||'自動'}</span></>:showFlexLabel?<span>{shown}</span>:shown}
       </button>
       {issue&&<small className="unified-conflict-label">要確認</small>}
      </td>;
     })}
    </tr>)}</tbody>
   </table>
  </TableViewport>
 </>;
}
