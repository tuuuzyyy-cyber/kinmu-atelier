'use client';

import {useState} from 'react';
import {Select} from 'radix-ui';
import {Check,ChevronDown} from 'lucide-react';
import {SEASONAL_LEAVE,canRequestSeasonalLeave,dutiesForDay,FLEX_REST,restLabelForDisplay} from '../public/roster-rules.mjs';
import {dateFromDay,isoDay} from '../lib/roster-dates';
import StaffRestResult from './staff-rest-result';
import type {Roster,StaffingEntry} from '../lib/roster-types';
import {canRequestAnnualLeave,isStaffRest,staffingDay,type Config} from './staffing-input-rules';

export default function StaffInputDialog({cfg,person,day,roster,verifiedRoster,onHope,onRest,onRemove,onDay,disabled}:{
 cfg:Config; person:number; day:number; roster?:Roster; verifiedRoster?:Roster; disabled:boolean;
 onHope:(value:string,index?:number)=>void; onRest:(kind:'廃休'|'買上',duty:number|'補助'|undefined,source:number|undefined,index:number|undefined)=>void;
 onRemove:(index:number,button:HTMLButtonElement)=>void; onDay:()=>void;
}){
 const j=day-cfg.startNum;
 const staff=cfg.staff[person];
 const {rows,excluded,locks,fixedByPerson}=staffingDay(cfg,day);
 const named=rows.filter(({row})=>row.name?.trim()===staff.name.trim());
 const existing=named.length===1&&isStaffRest(named[0].row)?named[0]:undefined;
 const previous=cfg.hope[person]?.[j]??'';
 const [mode,setMode]=useState<'hope'|'廃休'|'買上'>(()=>existing?.row.kind==='廃休'||existing?.row.kind==='買上'?existing.row.kind:'hope');
 const [hope,setHope]=useState(previous);
 const savedDuty=existing?.row.supportSlot!=null?'補助':existing?.row.dutyIndex??-1;
 const [duty,setDuty]=useState<number|'補助'>(savedDuty);
 const [source,setSource]=useState<number|null>(existing?.row.restSourceNum??null);
 const [confirmed,setConfirmed]=useState(false);
 const weekday=dateFromDay(day).getUTCDay();
 const holiday=cfg.hol.includes(day);
 const noBuyout=holiday||weekday===0;
 const noCancellation=holiday||weekday===6;
 const locked=locks.length>0;
 const fixedElsewhere=new Set(fixedByPerson.filter((_,index)=>index!==person));
 const otherDuties=new Set(rows.filter(({index})=>index!==existing?.index).flatMap(({row})=>row.dutyIndex!=null?[row.dutyIndex]:[]));
 const activeDuties=dutiesForDay(cfg,day).required;
 const dutyOptions=cfg.duty.map((name,index)=>({name,index,allowed:!!name&&(staff.kind==='応援要員'||!!staff.ok[index])&&!excluded.has(name)&&!fixedElsewhere.has(name)&&!otherDuties.has(index)}));
 const restLabel=mode==='廃休'?'週休':'非番';
 const weekStart=cfg.startNum+Math.floor(j/7)*7;
 const usingExisting:StaffingEntry|undefined=existing?.row.kind===mode?existing?.row:undefined;
 const usedRest=verifiedRoster?.extraRestUses?.[person+':'+j];
 const sourceDates=Array.from({length:Math.min(7,cfg.endNum-weekStart+1)},(_,i)=>weekStart+i)
  .filter(date=>{
   const n=date-cfg.startNum;
   const saved=date===usingExisting?.restSourceNum;
   const actual=roster?.verified!==false&&roster?.values[person]?.[n]===restLabel;
   const available=(date===day||!cfg.hope[person]?.[n])&&!cfg.rosterLocks?.[date]?.length;
   const used=cfg.extraRaw.some((row,index)=>index!==existing?.index&&row.name?.trim()===staff.name.trim()&&row.restSourceNum===date);
   return available&&!used&&(saved||actual);
  });
 const modeChange=(value:typeof mode)=>{
  setMode(value);
  setConfirmed(false);
  setSource(existing?.row.kind===value?existing.row.restSourceNum??null:null);
 };
 const hopeDuty=cfg.duty.indexOf(hope);
 const hopeConflict=hopeDuty>=0&&(!dutyOptions[hopeDuty].allowed||!activeDuties.includes(hopeDuty));
 const sourceValid=source===null||sourceDates.includes(source);
 const namedConflict=named.length>0&&!existing;
 const wantsReplacement=mode==='hope'?!!existing:!!previous;
 const sameRest=existing?.row.kind===mode&&savedDuty===duty&&(existing.row.restSourceNum??null)===source&&!previous;
 const dutyAllowed=duty==='補助'||(duty===-1
  ?dutyOptions.some(o=>o.allowed&&activeDuties.includes(o.index))
  :dutyOptions[duty]?.allowed);
 const restAllowed=!(noBuyout&&mode==='買上')&&!(noCancellation&&mode==='廃休')&&dutyAllowed&&sourceValid&&!namedConflict;
 const seasonalAllowed=canRequestSeasonalLeave(weekday);
 const sundayNonban=weekday===0&&hope==='非番';
 const annualLeaveUnavailable=!canRequestAnnualLeave(day,cfg.hol);
 const hopeAllowed=(seasonalAllowed||!SEASONAL_LEAVE.includes(hope))&&!(annualLeaveUnavailable&&hope==='年休')&&!sundayNonban&&!hopeConflict&&!(namedConflict&&!!hope&&!(hope==='補助'&&named.every(({row})=>staffingOrdinary(row))));
 const canSave=!disabled&&!locked&&(!wantsReplacement||confirmed)&&(mode==='hope'?hopeAllowed:restAllowed&&!sameRest);
 const title=mode==='hope'?'休み・固定勤務を指定':'廃休・買上を指定';

 if(staff.kind==='応援要員'){
  const valid=!hope||dutyOptions.some(o=>o.name===hope&&o.allowed&&activeDuties.includes(o.index));
  return <form className="unified-input-form" onSubmit={e=>{e.preventDefault();if(valid&&!locked&&!disabled)onHope(hope)}}>
   <h2>応援要員の固定勤</h2><p>{staff.name}さん · {isoDay(day)}</p>
   <label>固定する担務<select data-dialog-hint="応援要員は当日の担務を選択します。勤務しない日は指定なしにします。" data-dialog-detail="休暇や補助は入りません。欠区とほかの人が固定済みの担務は選べません。" value={hope} disabled={locked||disabled} onChange={e=>setHope(e.target.value)}>
    <option value="">指定なし（空欄）</option>
    {previous&&!cfg.duty.includes(previous)&&<option disabled value={previous}>{previous}（解除してください）</option>}
    {dutyOptions.map(({name,index,allowed})=><option key={index} disabled={!allowed||!activeDuties.includes(index)} value={name}>{name}</option>)}
   </select></label>
   <p>{locked?'先に勤務表の固定を解除してください。':!valid?'この指定は使えません。別の担務または指定なしを選んでください。':'指定のない日は空欄です。応援要員の連勤日数はご自身で確認してください。'}</p>
   {existing&&!locked&&<button type="button" className="button secondary" disabled={disabled} onClick={e=>onRemove(existing.index,e.currentTarget)}>以前の増員指定を解除</button>}
   <button className="button primary" disabled={!valid||disabled||locked} type="submit">保存</button>
  </form>
 }
 const choices=[
  {value:'',label:'自動配置（指定なし）',disabled:false},
  ...[FLEX_REST,'年休','特別休',...SEASONAL_LEAVE,'非番','週休','祝日休','補助','研修','出張'].map(value=>({
   value,label:restLabelForDisplay(value),
   disabled:SEASONAL_LEAVE.includes(value)?!seasonalAllowed:value==='年休'?annualLeaveUnavailable:value==='非番'&&weekday===0
  })),
  ...dutyOptions.map(({name,index,allowed})=>({
   value:name,label:(name||'担務'+(index+1))+(excluded.has(name)?'（欠区）':''),
   disabled:!allowed||!activeDuties.includes(index)
  }))
 ];
 return <form className="unified-input-form" onSubmit={e=>{
  e.preventDefault();
  if(!canSave)return;
  if(mode==='hope')onHope(hope,existing?.index);
  else onRest(mode,duty===-1?undefined:duty,source??undefined,existing?.index);
 }}>
  <h2>{title}</h2>
  <p>{staff.name}さん · {isoDay(day).replaceAll('-','/')}</p>
  {locked&&<p data-dialog-hint="固定中の日です。内容を変更するには勤務表で日の固定を解除してください。" data-dialog-detail="変更したい日付を勤務表で確認し、固定を解除してからこのマスを開き直します。" className="info-box">勤務表を固定した日です。編集するには勤務表で固定を解除してください。</p>}
  <label>入力の種類<select className="staff-input-mode" data-dialog-hint="この職員に登録する内容を「希望休・指定勤」「廃休」「買上」から選びます。" data-dialog-detail="個人の休みや担務を決めたいときは「希望休・指定勤」を選びます。" value={mode} disabled={disabled||locked} onChange={e=>modeChange(e.target.value as typeof mode)}>
   <option value="hope">希望休・指定勤</option><option disabled={noCancellation}>廃休</option><option disabled={noBuyout}>買上</option>
  </select></label>
  {!existing&&usedRest&&mode==='hope'&&<StaffRestResult result={usedRest}/>}
  {mode==='hope'?<div className="hope-choice-field">
   <span>休み・固定勤務</span>
   <Select.Root value={String(choices.findIndex(item=>item.value===hope))} disabled={disabled||locked}
    onValueChange={key=>{const item=choices[Number(key)];if(item&&!item.disabled)setHope(item.value)}}>
    <Select.Trigger aria-label="休み・固定勤務" className="hope-choice-trigger" data-dialog-hint="希望する休みや固定する担務を選びます。冬休・夏休は月曜〜金曜に指定できます。「自動配置（指定なし）」で希望の指定を外せます。" data-dialog-detail="冬休・夏休は月曜〜金曜の祝日も指定でき、年休の回数には含みません。指定を外すと、作成時にその日の配置を再び選べます。">
     <Select.Value>{choices.find(item=>item.value===hope)?.label??hope}</Select.Value>
     <Select.Icon className="hope-choice-icon"><ChevronDown size={17}/></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
     <Select.Content className="hope-choice-list" position="popper" sideOffset={4} collisionPadding={12} aria-label="休み・固定勤務">
      <Select.Viewport className="hope-choice-scroll">
       {choices.map((item,i)=><Select.Item key={i} value={String(i)} disabled={item.disabled} className="hope-choice-item">
        <Select.ItemText>{item.label}</Select.ItemText>
        <Select.ItemIndicator className="hope-choice-icon"><Check size={17}/></Select.ItemIndicator>
       </Select.Item>)}
      </Select.Viewport>
     </Select.Content>
    </Select.Portal>
   </Select.Root>
  </div>:<>
   {usingExisting&&<StaffRestResult result={usedRest?.kind===mode?usedRest:undefined}/>}
   <label>担当区<select data-dialog-hint="廃休・買上で入る担当区または「補助」を選びます。" data-dialog-detail="「自動」は担当可能な区を選びます。「補助」はこの職員を補助に配置します。" value={duty} disabled={disabled||locked} onChange={e=>setDuty(e.target.value==='補助'?'補助':Number(e.target.value))}>
    <option value={-1}>自動</option>
    <option value="補助">補助</option>
    {dutyOptions.map(({name,index,allowed})=><option key={index} value={index} disabled={!allowed}>{name||'担務'+(index+1)}{excluded.has(name)?'（欠区）':''}</option>)}
   </select></label>
   <label>使う{restLabel}<select data-dialog-hint="使う休日を選びます。「自動（同じ週）」では勤務表の作成時に日付を探します。" data-dialog-detail="使う休日の日付まで決まっていれば候補から選びます。決めていない場合は同じ週の中で探せます。" value={source??''} disabled={disabled||locked} onChange={e=>setSource(e.target.value===''?null:Number(e.target.value))}>
    <option value="">自動（同じ週）</option>
    {source!==null&&!sourceDates.includes(source)&&<option value={source} disabled>{isoDay(source).replaceAll('-','/')}（要確認）</option>}
    {sourceDates.map(date=><option key={date} value={date}>{isoDay(date).replaceAll('-','/')}</option>)}
   </select></label>
   <p className="fine muted">日付の候補は前回の検証済み勤務表を参照します。自動にすると生成時に同じ週の{restLabel}を探します。</p>
   {!restAllowed&&!namedConflict&&<p className="info-box">担当区・補助の選択と{restLabel}の日付を確認してください。</p>}
  </>}
  {!seasonalAllowed&&mode==='hope'&&<p className="fine muted">冬休・夏休は月曜〜金曜に指定できます。</p>}
  {annualLeaveUnavailable&&mode==='hope'&&<p className="fine muted">年休・計年は土日祝に指定できません。</p>}
  {sundayNonban&&mode==='hope'&&<p className="info-box">日曜日に非番は指定できません。</p>}
  {hopeConflict&&mode==='hope'&&<p className="info-box">選択中の担務は、欠区・配置対象外・ほかの職員の固定指定・増員や欠員の指定・担当可否のいずれかに該当します。</p>}
  {namedConflict&&<p className="info-box">この職員には同日の増員・欠員の指定があります。 <button className="text-link" type="button" onClick={onDay}>増員の設定を開く</button></p>}
  {wantsReplacement&&!locked&&<label className="input-confirm"><input data-dialog-hint="既存の指定を置き換える場合は、変更内容を確認してチェックします。" data-dialog-detail="元の指定と新しい指定を見比べてから、置き換えてよい場合にチェックしてください。" type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
   {mode==='hope'?existing?.row.kind:restLabelForDisplay(previous)}を解除し、選択した内容に変更する
  </label>}
  <div className="unified-input-actions">
   {existing&&!locked&&<button type="button" className="button secondary" disabled={disabled} onClick={e=>onRemove(existing.index,e.currentTarget)}>廃休・買上を解除</button>}
   <button data-dialog-hint="「保存」でこの職員の指定を登録します。勤務表には次の自動作成で反映されます。" data-dialog-detail="保存後も別の職員や日付を続けて入力できます。入力が済んだら勤務表を作成します。" type="submit" className="button primary" disabled={!canSave}>保存</button>
  </div>
 </form>;
}

function staffingOrdinary(row:StaffingEntry){
 return row.mode!=='vacancy'&&row.dutyIndex==null&&(!row.kind||row.kind==='指定なし');
}
