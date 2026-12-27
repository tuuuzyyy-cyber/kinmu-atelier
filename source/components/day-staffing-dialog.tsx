'use client';

import {useMemo,useState} from 'react';
import {dayCapacity} from '../lib/day-capacity.mjs';
import {dateFromDay,isoDay} from '../lib/roster-dates';
import type {StaffingEntry} from '../lib/roster-types';
import {supportTargetFor} from '../public/roster-rules.mjs';
import {autoRest,countsTowardStaffingLimit,isStaffRest,nextSupportSlot,staffingDay,staffingHint,staffingDetail,type Config} from './staffing-input-rules';

function rowLabel(row:StaffingEntry,cfg:Config){
 const method=row.kind==='廃休'||row.kind==='買上'?row.kind:'';
 const area=isStaffRest(row)&&row.dutyIndex==null
  ? (row.supportSlot!=null?'補助':'自動（担当区のみ）')
  : row.autoDuty?'自動（担当区のみ）':row.dutyIndex!=null?cfg.duty[row.dutyIndex]??'担当区を確認':row.supportSlot!=null?'補助区'+row.supportSlot:'補助';
 return [row.mode==='vacancy'?'欠員':'増員 '+row.count+'人',method,area,row.name].filter(Boolean).join(' · ');
}

export default function DayStaffingDialog({cfg,day,disabled,onSave,onRemove,onStaff}:{
 cfg:Config; day:number; disabled:boolean;
 onSave:(values:Omit<StaffingEntry,'row'|'num'>,index?:number)=>void;
 onRemove:(index:number,button:HTMLButtonElement)=>void;
 onStaff:(person:number)=>void;
}){
 const {rows,excluded,locks,fixedByPerson}=staffingDay(cfg,day);
 const [index,setIndex]=useState<number|null>(null);
 const [form,setForm]=useState<{
  kind:string;name:string;dutyIndex:number;count:number;
 }|null>(null);
 const holiday=cfg.hol.includes(day);
 const weekday=dateFromDay(day).getUTCDay();
 const noBuyout=holiday||weekday===0;
 const noCancellation=holiday||weekday===6;
 const locked=locks.length>0;
 const target=supportTargetFor(cfg,day);
 const current=rows.find(entry=>entry.index===index)?.row;
 const mode=current?.mode??'extra';
 const otherRows=rows.filter(entry=>entry.index!==index);
 const j=day-cfg.startNum;

 function open(row?:StaffingEntry,editIndex?:number){
  setIndex(editIndex??null);
  setForm({kind:row?(row.kind||'指定なし'):autoRest,name:row?.name??'',dutyIndex:row?.dutyIndex??(!row||row.autoDuty?-2:-1),count:row?.count??1});
 }
 function update(update:Partial<NonNullable<typeof form>>){
  setForm(form=>form?{...form,...update}:null);
 }

 const options=cfg.duty.map((name,duty)=>({
  name,duty,allowed:!!name&&!excluded.has(name)&&!otherRows.some(({row})=>row.dutyIndex===duty)&&
   (!fixedByPerson.includes(name)||(mode==='vacancy'&&form?.kind==='指定なし')),
 }));
 const people=cfg.staff.map((p,i)=>{
  const fixed=fixedByPerson[i],duty=form?.dutyIndex??-1;
  const allowed=p.kind!=='応援要員'&&(!fixed||(duty===-1&&form?.kind==='指定なし'&&(cfg.duty.includes(fixed)||fixed==='補助')))&&
   (duty===-2?p.ok.some(Boolean):duty===-1||!!p.ok[duty])&&!otherRows.some(({row})=>row.name?.trim()===p.name.trim());
  return {name:p.name,allowed};
 });
 const usedCount=otherRows.reduce((total,{row})=>total+(countsTowardStaffingLimit(row)?Number(row.count):0),0);
 const remaining=Math.max(0,cfg.staff.length-usedCount);
 const exceedsDailyLimit=!!form&&countsTowardStaffingLimit({mode,kind:form.kind})&&usedCount+form.count>cfg.staff.length;
 const personValid=!form?.name||(people.filter(p=>p.name===form.name).length===1&&people.some(p=>p.name===form.name&&p.allowed));
 const valid=form&&!(noBuyout&&form.kind==='買上')&&!(noCancellation&&form.kind==='廃休')&&(form.dutyIndex!==-2||form.kind===autoRest)&&!exceedsDailyLimit&&Number.isInteger(form.count)&&form.count>=1&&form.count<=cfg.staff.length&&
  (form.dutyIndex<0?mode!=='vacancy':options[form.dutyIndex]?.allowed)&&personValid&&
  (form.count===1||(!form.name&&form.dutyIndex<0&&mode==='extra'));
 const allowNew=day>=cfg.startNum&&day<=cfg.endNum;
 const check=useMemo(()=>allowNew?dayCapacity(cfg)[day-cfg.startNum]:undefined,[cfg,day,allowNew]);
 return <div className="unified-input-form">
  <h2>{allowNew?'配置チェック・増員':'増員'}</h2>
  <p>{isoDay(day).replaceAll('-','/')}</p>
  {check&&!form&&<section className={'capacity-detail capacity-'+check.level} aria-live="polite">
   <strong>{check.label}</strong>
   <p>{check.reason}</p>
   <small>日ごとの判定です。週内の振替・連続勤務・年休回数は自動生成時に確認します。</small>
  </section>}
  {(excluded.size>0||target>0)&&<div className="info-box">{excluded.size>0&&<p>欠区 {Array.from(excluded).join('、')}</p>}
   {target>0&&<p>増区(補助) 最低{target}人</p>}</div>}
  {locked&&<p data-dialog-hint="固定中の日です。内容を変更するには勤務表で日の固定を解除してください。" data-dialog-detail="勤務表で対象の日付の固定を解除してから、その日の増員を編集してください。" className="info-box">変更するには勤務表でこの日の固定を解除してください。</p>}
  {rows.length>0?<ul data-dialog-hint="登録済みの設定です。内容を押すと編集でき、「解除」から取り消せます。" data-dialog-detail="同じ日付に追加登録する前に、担当区と人数を見て重複がないか確認します。" className="day-staffing-list">{rows.map(({row,index})=>{
   const person=cfg.staff.findIndex(p=>p.name.trim()===row.name?.trim());
   return <li key={index}><button type="button" className="text-link" disabled={disabled} onClick={()=>{
    if(!row.autoDuty&&isStaffRest(row)&&person>=0&&j>=0&&j<=cfg.endNum-cfg.startNum&&!rows.some(other=>other.index!==index&&other.row.name?.trim()===row.name?.trim()))onStaff(person);
    else open(row,index);
   }}>{rowLabel(row,cfg)}</button>
   <button type="button" className="text-link" disabled={disabled||locked} onClick={e=>onRemove(index,e.currentTarget)}>解除</button></li>;
  })}</ul>:<p className="fine muted">この日の設定は未登録です。</p>}
  {!form&&allowNew&&<button data-dialog-hint="「設定を追加」を押すと、この日の増員の入力欄が開きます。" data-dialog-detail="例：通常より1人多く必要な日を選び、ここからその日の追加分を登録します。" type="button" className="button secondary" disabled={disabled||locked} onClick={()=>open()}>設定を追加</button>}
  {form&&<form className="unified-input-form day-staffing-fields" onSubmit={e=>{
   e.preventDefault();
   if(!valid||disabled||locked)return;
   const dutyIndex=form.dutyIndex<0?undefined:form.dutyIndex;
   const name=form.name||undefined;
   const supportSlot=form.dutyIndex===-1&&mode==='extra'
    ? current?.supportSlot??nextSupportSlot(cfg.extraRaw,day)
    : undefined;
   onSave({mode,kind:form.kind,name,count:form.count,dutyIndex,supportSlot,...(form.dutyIndex===-2?{autoDuty:true as const}:{}),
    ...(current?.name===name&&current?.kind===form.kind?{restSourceNum:current.restSourceNum,fromStaffCell:current.fromStaffCell}:{})},index??undefined);
   setForm(null);
  }}>
   <h3>{index===null?'増員を追加':mode==='vacancy'?'欠員の設定を変更':'増員の設定を変更'}</h3>
   {form.kind===autoRest?<p className="fine" data-dialog-hint={staffingHint} data-dialog-detail={staffingDetail}>{staffingHint}</p>:
    <p className="fine">登録済みの指定：{form.kind}。自動に変更する場合は解除して追加し直してください。</p>}
   <label>担当区<select data-dialog-hint="増員する担当区を選びます。「補助」は担当区を指定しない増員です。" data-dialog-detail="例：104の応援が必要なら104を、担当区を決めずに人数を増やすなら補助を選びます。" value={form.dutyIndex} disabled={disabled||locked} onChange={e=>update({dutyIndex:Number(e.target.value)})}>
    {mode==='extra'&&(form.kind===autoRest||form.dutyIndex===-2)&&<option disabled={form.kind!==autoRest} value={-2}>自動（担当区のみ）</option>}
    <option value={-1} disabled={mode==='vacancy'}>{mode==='vacancy'?'担当区を選択':'補助（担当区の指定なし）'}</option>
    {options.map(({name,duty,allowed})=><option key={duty} value={duty} disabled={!allowed||form.count>1}>{name||'担務'+(duty+1)}{excluded.has(name)?'（欠区）':''}</option>)}
   </select></label>
   {mode==='extra'&&form.dutyIndex<0&&!form.name&&<label>人数<input data-dialog-hint="この日に追加する人数を入力します。" data-dialog-detail="この増員設定に割り当てる人数です。例：補助を2人分登録するなら「2」を入力します。上限は、その日に追加登録できる残り人数です。" type="number" min={1} max={Math.max(1,remaining)} value={form.count||''}
    disabled={disabled||locked} onChange={e=>update({count:Number(e.target.value)})}/></label>}
   {mode==='extra'&&form.count===1&&(form.kind==='指定なし'||form.kind===autoRest||!!current?.name)&&<label>職員<select data-dialog-hint="担当する職員を選びます。「指定なし」は自動配置に任せます。" data-dialog-detail="特定の人を増員に入れたい場合は氏名を選びます。勤務方法は自動で決まります。廃休・買上を指定する場合は職員のマスを開きます。" value={form.name}
    disabled={disabled||locked} onChange={e=>update({name:e.target.value})}>
    <option value="">指定なし</option>
    {!!form.name&&!cfg.staff.some(p=>p.name===form.name)&&<option value={form.name} disabled>{form.name}（要確認）</option>}
    {people.map(({name,allowed},i)=><option key={i} value={name} disabled={!allowed}>{name}</option>)}
   </select></label>}
   {mode==='extra'&&(form.kind==='廃休'||form.kind==='買上')&&!form.name&&<p className="fine muted">職員を指定する廃休・買上は、その職員のマスから登録できます。</p>}
   {form.dutyIndex===-2&&<p className="fine muted">{form.kind===autoRest?'通常勤務で担当区が埋まる場合、出勤人数は増えないことがあります。':'担当区を選び直してください。'}</p>}
   {exceedsDailyLimit&&<p className="info-box" role="status">同じ日の増員人数は職員数（{cfg.staff.length}人）までです。この設定で登録できる残り人数は{remaining}人です。</p>}
   <div className="unified-input-actions"><button type="button" className="button secondary" onClick={()=>setForm(null)}>キャンセル</button>
    <button data-dialog-hint="「保存」でこの日の設定に登録します。「キャンセル」で編集中の内容を取り消せます。" data-dialog-detail="保存後は登録済みの一覧で担当区と人数を確認できます。内容を押すと編集できます。" type="submit" className="button primary" disabled={!valid||disabled||locked}>保存</button></div>
  </form>}
 </div>;
}
