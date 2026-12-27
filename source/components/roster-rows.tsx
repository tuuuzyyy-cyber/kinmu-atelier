'use client';
import {memo} from 'react';
import type {Cfg} from '../lib/settings-types';
import type {Roster,StaffingEntry} from '../lib/roster-types';
import {restLabelForDisplay,scheduleCellTone} from '../public/roster-rules.mjs';
import {dayLabel,rest,redDateColumn} from '../lib/roster-display';

type Props={
 cfg:Cfg;previousCfg:Cfg|null;visible:{n:number;j:number}[];
 roster?:Roster;stale:boolean;disabled:boolean;
 setInputTarget:(target:{person:number;day:number})=>void;
};

export default memo(function RosterRows({cfg,previousCfg,visible,roster,stale,disabled,setInputTarget}:Props){
 const people=cfg.staff.map((p,i)=>({...p,i}));
 const counts=people.map(()=>({廃休:0,買上:0}));
 for(const [key,use] of Object.entries(roster?.extraRestUses??{})){
  const row=counts[Number(key.split(':')[0])];
  if(row)row[use.kind]++;
 }
 function pendingCellLabel(person:number,j:number){
  if(!roster||!stale||!previousCfg)return '';
  const current=cfg.hope[person]?.[j]||'';
  const before=previousCfg.hope?.[person]?.[j]||'';
  const sameCell=(row:StaffingEntry)=>row.name===cfg.staff[person].name&&row.num===cfg.startNum+j&&
   (row.kind==='買上'||row.kind==='廃休');
  const extra=cfg.extraRaw.find(sameCell);
  const oldExtra:StaffingEntry|undefined=previousCfg.extraRaw?.find(sameCell);
  if(extra&&(extra.kind!==oldExtra?.kind||extra.dutyIndex!==oldExtra?.dutyIndex||extra.supportSlot!==oldExtra?.supportSlot||extra.restSourceNum!==oldExtra?.restSourceNum)){
   return [extra.kind,extra.supportSlot!=null?'補助':extra.dutyIndex!=null?cfg.duty[extra.dutyIndex]:''].filter(Boolean).join('・');
  }
  if(current===before&&!(oldExtra&&!extra))return '';
  return current==='年休'&&cfg.staff[person].kind==='本務者'?'計年':restLabelForDisplay(current||(cfg.staff[person].kind==='応援要員'?'解除':'自動'));
 }
 return <tbody>{people.map(p=>
    <tr key={p.i}>
    <td className="staff-col">
    <div className="roster-person"><span className={'person-avatar tone'+p.i%4}>{p.name.slice(0,1)}</span><b>{p.name}</b>{roster&&p.kind!=='応援要員'&&<small className="rest-counts">{(['廃休','買上'] as const).map(kind=><span key={kind}>{kind}<strong>{counts[p.i][kind]}</strong></span>)}</small>}</div></td>
   {visible.map(({n,j})=>{let v=roster?.values[p.i]?.[j]||'',label=v==='年休'&&p.kind==='本務者'?'計年':restLabelForDisplay(v),restLabel=roster?.extraRestLabels?.[p.i+':'+j];const pending=pendingCellLabel(p.i,j);
    return <td key={j} className={redDateColumn(n,cfg.hol)}>
     <button disabled={disabled||p.kind==='応援要員'} onClick={()=>setInputTarget({person:p.i,day:n})} data-roster-guide="cell"
      className={'duty-chip '+(pending?'pending-input ':'')+(roster?.issueCells?.[p.i+':'+j]?'review-cell ':'')+(cfg.duty.includes(v)&&!restLabel?'hope-auto':scheduleCellTone(v,!!restLabel))}
      title={p.kind==='応援要員'?'希望休・指定勤から指定してください':`${p.name} ${dayLabel(n)} ${label}${pending?'／次回の指定：'+pending:''}：クリックで希望を指定`}>{pending?<span className="pending-stack"><span aria-hidden="true" className="pending-size">週休<br/>104</span><span className="pending-lines"><span>{[restLabel,label||'—'].filter(Boolean).join('・')}</span><strong>{pending}</strong></span></span>:<>{restLabel&&<>{restLabel}<br/></>}{label||(p.kind==='応援要員'?'':'—')}{cfg.hope[p.i]?.[j]&&<i/>}</>}</button></td>})}<td className="sum-col count">{roster?.values[p.i]?.filter(v=>v&&!rest(v)).length??'—'}</td>
    <td className="sum-col count muted">
 {roster?.values[p.i] ? ['非番','週休'].map(kind=>roster.values[p.i].filter(v=>v===kind).length).join('／') : '—'}
</td>
    <td className="sum-col count muted">
 {roster?.values[p.i] ? [
  roster.values[p.i].filter(v=>v==='年休'||v==='計年').length,
  roster.values[p.i].filter(v=>v==='特別休').length
 ].join('／') : '—'}
</td></tr>)}</tbody>;
});
