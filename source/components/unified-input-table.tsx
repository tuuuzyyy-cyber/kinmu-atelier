'use client';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogTitle} from './ui/alert-dialog';
import GuideExplanation from './guide-explanation';
import {useGuidePopup} from './use-guide-popup';

import {releasableRest} from '../lib/full-rest.mjs';
import {dayCapacity} from '../lib/day-capacity.mjs';
import {useEffect,useMemo,useRef,useState} from 'react';
import {dateFromDay,isoDay} from '../lib/roster-dates';
import {restLabelForDisplay,FLEX_REST,scheduleCellTone,supportTargetFor} from '../public/roster-rules.mjs';
import type {Roster} from '../lib/roster-types';
import TableViewport from './table-viewport';
import {isStaffRest,staffingDay,type Config} from './staffing-input-rules';

export const hopeSteps=[
 {title:'日付ボタン',hint:'緑は余裕あり、黄は余裕なし、赤は不足や指定の重複です。日付を押すと理由を確認でき、増員も設定できます。',detail:'希望休・指定勤、担当可否、増員・欠区と補助人数から、その日の配置を確認します。週内の振替や連続勤務は自動生成時に確認します。増員は担当区と人数を選び、1人のときは職員も指定できます。例：火曜日だけ通常より1人多く必要なら、その日付を開き「設定を追加」で担当区と人数を入力して保存します。'},
 {title:'職員のマス',hint:'職員名と日付が交わるマスを押すと、その人の希望休・指定勤・廃休・買上を指定できます。',detail:'例：田中さんの火曜日を休みにしたいときは、田中さんの行と火曜日の列が交わるマスを開きます。希望する休みを選んで保存してください。'},
 {title:'全休ボタン',hint:'行の右端にある「全休」で、全休の設定・解除ができます。週表示でも作成期間全体が対象です。',detail:'職員名と期間を確認し、「全休にする」を押すと、入力済みの希望休・指定勤を上書きし、その職員の廃休・買上の指定を解除します。「全休を解除」は個別に指定した分も含め、固定日以外の「おまかせ」だけを「自動」に戻します。上書き前の内容は復元されません。'},
];

export default function UnifiedInputTable({cfg,days,disabled,roster,initialDay,guide,onFullRest,onRelease,onStaff,onDay}:{
 cfg:Config; days:number[]; disabled:boolean; roster?:Roster; initialDay?:number;
 guide?:{index:number;onBack:()=>void;onList:()=>void;onNext:()=>void;onPass:()=>void};
 onFullRest:(person:number)=>void; onRelease:(person:number)=>void;
 onStaff:(person:number,day:number)=>void; onDay:(day:number)=>void;
}){
 const [week,setWeek]=useState(()=>initialDay===undefined?0:Math.floor(days.indexOf(initialDay)/7)+1);
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 const target=useRef<HTMLButtonElement>(null);
 const guideIndex=guide?.index;
 const regular=cfg.staff.findIndex(p=>p.kind!=='応援要員');
 useEffect(()=>{
  if(guideIndex===undefined||!target.current)return;
  target.current.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  positionPopup(target.current);
 },[guideIndex,week,positionPopup]);
 const [selected,setSelected]=useState<number|null>(null);
 const person=selected===null?undefined:cfg.staff[selected];
 const locked=days.filter(day=>cfg.rosterLocks?.[day]?.length);
 const assigned=person?cfg.extraRaw.filter(row=>days.includes(row.num)&&row.name?.trim()===person.name.trim()):[];
 const blocked=assigned.filter(row=>!isStaffRest(row));
 const releaseCount=selected===null?0:releasableRest(cfg,selected).length;
 const replaced=selected===null?0:cfg.hope[selected].slice(0,days.length).filter(value=>value&&value!==FLEX_REST).length;
 const capacity=useMemo(()=>dayCapacity(cfg),[cfg]);
 const weeks=Math.ceil(days.length/7);
 const dates=days.flatMap((day,j)=>{
  if(week>0&&week<=weeks&&Math.floor(j/7)!==week-1)return [];
  const date=dateFromDay(day),weekday=date.getUTCDay(),holiday=cfg.hol.includes(day);
  const {rows,excluded,locks,fixedByPerson}=staffingDay(cfg,day);
  const vacancy=rows.filter(({row})=>row.mode==='vacancy');
  const extras=rows.filter(({row})=>row.mode!=='vacancy');
  const support=supportTargetFor(cfg,day);
  return [{day,j,date,check:capacity[j],weekday,holiday,rows,excluded,locks,fixedByPerson,vacancy,extras,support}];
 });
 return <>
  <div className="unified-table-controls"><label>表示期間 <select aria-label="希望休・指定勤の表示期間" value={week<=weeks?week:0} onChange={e=>setWeek(Number(e.target.value))}>
   <option value={0}>全期間</option>{Array.from({length:weeks},(_,i)=><option value={i+1} key={i}>第{i+1}週</option>)}
  </select></label></div>
  {guide&&inDock(<aside ref={popupRef} className={popupClass} aria-label="希望休・指定勤のボタン案内">
   <GuideExplanation key={guide.index} detail={hopeSteps[guide.index].detail}>
    <div aria-live="polite"><strong>{hopeSteps[guide.index].title}</strong>
     <p id="hope-guide-explanation">{guide.index===1&&cfg.staff[0]?.kind==='応援要員'?'応援要員は固定する担務だけを選びます。指定を解除すると空欄に戻ります。':hopeSteps[guide.index].hint}</p>
    </div>
   </GuideExplanation>
   <div className="guide-actions"><button type="button" className="button secondary" onClick={guide.onBack}>戻る</button><button type="button" className="button primary" disabled={disabled||!dates.length||(!cfg.staff.length&&guide.index!==0)} onClick={()=>target.current?.click()}>{guideIndex===2?'確認画面を開く':'開いて説明を見る'}</button>
   <button type="button" className="button secondary" onClick={guide.onNext}>{guide.index<hopeSteps.length-1&&cfg.staff.length>0&&(guide.index!==1||regular>=0)?'次のボタンへ':'勤務表の作成へ'}</button>
   <button type="button" className="button secondary" onClick={guide.onPass}>この手順をパス</button><button type="button" className="button secondary" onClick={guide.onList}>手順一覧</button></div>
  </aside>)}
  <TableViewport title="希望休・指定勤">
   <table className="hope-table unified-hope-table">
    <thead><tr><th scope="col" className="staff-col">職員名</th>{dates.map(({day,date,check,weekday,holiday,excluded,vacancy,extras,support,locks,rows,fixedByPerson})=>{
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
      <button ref={guideIndex===0&&day===dates[0].day?target:undefined} aria-describedby={guideIndex===0&&day===dates[0].day?'hope-guide-explanation':undefined} className={'unified-date'+(guideIndex===0&&day===dates[0].day?' guide-field-active':'')} type="button" aria-haspopup="dialog" aria-label={isoDay(day)+'の増員設定　'+check.label}
       title={[check.reason,details].filter(Boolean).join(' ')} disabled={disabled} onClick={()=>onDay(day)}>
       <time dateTime={isoDay(day)}>{date.getUTCMonth()+1}/{date.getUTCDate()}</time>
       <span className="unified-date-action">{holiday?'祝':'日月火水木金土'[weekday]}</span>
       <span className={'capacity-tag capacity-'+check.level}>{check.label}</span>
       {status.length>0&&<span className="unified-date-status">
        {status.map(item=><span key={item} className={item===excludedLabel?'unified-excluded':item==='要確認'?'unified-conflict':undefined}>{item==='補助 最低1人'?'補助確保':item}</span>)}
       </span>}
      </button>
     </th>;
    })}<th scope="col" className="full-rest-heading">全期間</th></tr></thead>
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
      const shown=restEntry?.supportSlot!=null?'補助':restEntry?requested||(roster?.extraDutyCells?.[p+':'+j]&&cfg.duty.includes(actual)?actual:''):
       showFlexLabel?'おまかせ':restLabelForDisplay(saved)||(entry?requested||'増員':staff.kind==='応援要員'?'':'自動');
      const ordinary=entry&&(!entry.kind||entry.kind==='指定なし')&&entry.dutyIndex==null;
      const issue=named.length>1||(!!saved&&excluded.has(saved))||
       (!!entry&&!!saved&&!(ordinary&&(cfg.duty.includes(saved)||saved==='補助'))&&!(restEntry?.restSourceNum!==undefined&&restEntry.dutyIndex==null&&cfg.duty.includes(saved)))||
       (!!requested&&(excluded.has(requested)||!staff.ok[entry!.dutyIndex!]||fixedByPerson.some((value,i)=>i!==p&&value===requested)))||
       (!!saved&&cfg.duty.includes(saved)&&(fixedByPerson.some((value,i)=>i!==p&&value===saved)||
        rows.some(({row})=>row.dutyIndex===cfg.duty.indexOf(saved)&&(row.mode!=='vacancy'||(!!row.kind&&row.kind!=='指定なし')))));
      const tone=scheduleCellTone(saved,!!restEntry,!!entry);
      const label=staff.name+' '+isoDay(day)+' '+(staff.kind==='応援要員'&&!shown?'固定勤を指定':restEntry?restEntry.kind+(shown?' '+shown:' 担当区は自動'):shown)+(issue?' 要確認':'')+(lock?' 表固定':'');
      return <td key={day} className={'hope-cell '+(holiday||weekday===0?'date-red-col':'')}>
       <button ref={guideIndex===1&&p===0&&day===dates[0].day?target:undefined} aria-describedby={guideIndex===1&&p===0&&day===dates[0].day?'hope-guide-explanation':undefined} type="button" className={(guideIndex===1&&p===0&&day===dates[0].day?'guide-field-active ':'')+'hope-input unified-hope-cell '+tone+(showFlexLabel?' hope-flex-label':'')+(issue?' unified-conflict':'')}
        aria-label={label} aria-haspopup="dialog" title={issue?'設定の重なりを確認':undefined}
        disabled={disabled} onClick={()=>onStaff(p,day)}>
        {restEntry?<><span>{restEntry.kind}</span><span>{shown||'自動'}</span></>:showFlexLabel?<span>{shown}</span>:shown}
       </button>
       {issue&&<small className="unified-conflict-label">要確認</small>}
      </td>;
     })}
     <td className="hope-cell">
      <button type="button" ref={guideIndex===2&&p===regular?target:undefined}
       aria-describedby={guideIndex===2&&p===regular?'hope-guide-explanation':undefined}
       className={guideIndex===2&&p===regular?'full-rest-button guide-field-active':'full-rest-button'} aria-label={staff.name+'さんの全休'} aria-haspopup="dialog"
       disabled={disabled||!days.length||staff.kind==='応援要員'} title={staff.kind==='応援要員'?'応援要員には休暇を設定できません':undefined} onClick={()=>setSelected(p)}>全休</button>
     </td>
    </tr>)}</tbody>
   </table>
  </TableViewport>
  {person&&selected!==null&&<AlertDialog open onOpenChange={open=>{if(!open)setSelected(null)}}>
   <AlertDialogContent className="delete-confirmation annual-confirmation">
    <AlertDialogTitle>{person.name}さんの全休</AlertDialogTitle>
    <AlertDialogDescription>
     {isoDay(days[0])} ～ {isoDay(days[days.length-1])}（全{days.length}日）
     <span className="block mt-3 font-bold">全休を解除</span>
     {releaseCount?<>
      <span className="block">「おまかせ」{releaseCount}日分を「自動」に戻します。個別に入力した「おまかせ」も含みます。</span>
      <span className="block">固定した日・固定勤・年休などの指定は残ります。全休で上書きした内容は復元されません。</span>
     </>:<span className="block">解除できる「おまかせ」はありません。勤務表の固定日は対象外です。</span>}
     <span className="block mt-3 font-bold">全休にする</span>
     {locked.length>0&&<span className="block">全休にするには勤務表の固定を解除してください。対象日　{locked.map(isoDay).join("、")}</span>}
     {blocked.length>0&&<span className="block">全休にするには先に日付ボタンから職員指定を解除してください。対象日　{blocked.map(row=>isoDay(row.num)).join('、')}</span>}
     {!locked.length&&!blocked.length&&<>
      <span className="block">全{days.length}日を「おまかせ」にします。</span>
      {replaced>0&&<span className="block">入力済みの希望休・指定勤{replaced}件を上書きします。</span>}
      {assigned.length>0&&<span className="block">この職員の廃休・買上の指定{assigned.length}件を解除します。</span>}
     </>}
    </AlertDialogDescription>
    <AlertDialogFooter className="flex-wrap">
     <AlertDialogCancel>キャンセル</AlertDialogCancel>
     <AlertDialogAction variant="outline" className="text-red-700 border-red-300" disabled={disabled||!releaseCount} onClick={()=>onRelease(selected)}>全休を解除</AlertDialogAction>
     {!locked.length&&!blocked.length&&<AlertDialogAction disabled={disabled} onClick={()=>onFullRest(selected)}>全休にする</AlertDialogAction>}
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>}
 </>;
}
