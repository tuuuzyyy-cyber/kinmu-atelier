'use client';
import DatePicker from './date-picker';
import DateListCalendar from './date-list-calendar';
import ReductionCalendar from './reduction-calendar';
import SupportCalendar from './support-calendar';
import {searchLimitSeconds} from '../public/optimizer/solve.mjs';
import {periodRestLimits,restTargetsFor,targetIssue} from '../public/optimizer/rest-targets.mjs';
import {dateFromDay} from '../lib/roster-dates';
import type {ReactNode} from 'react';
import type {SettingsProps,Cfg} from '../lib/settings-types';
type Props=SettingsProps & {days:number[];setError:(text:string)=>void;adjustmentClearControl:(kind:'keqRaw'|'extraRaw',label:string,count:number)=>ReactNode;reductionCounts:{clearable:number;protected:number}};
export default function BasicSettings({cfg,edit,active,inputsDisabled,days,setError,adjustmentClearControl,reductionCounts}:Props){
 const restLimits=periodRestLimits(days,cfg.hol);
 function field(k:keyof Cfg,v:any){edit(n=>{(n as any)[k]=v})}
 function changePeriod(k:'startNum'|'endNum',v:number){if(!Number.isFinite(v))return;if(k==='startNum'&&dateFromDay(v).getUTCDay()!==0){setError('勤務開始日は日曜日を選択してください。');return}setError('');edit(n=>{const old=n.startNum;const rows=n.hope;n[k]=v;const len=n.endNum-n.startNum+1;n.hope=n.staff.map((_,i)=>Array.from({length:Math.max(0,Math.min(28,len))},(_,j)=>rows[i]?.[j+n.startNum-old]||''))})}
 return (
 <section data-guide-settings className="settings-card">
    <div className="section-title">
    <div>
    <h2>基本設定</h2><p>添付コードの初期値を反映しています。黄色の欄を編集できます。</p></div></div>
    <div className="form-grid">
    <label>開始日（日曜日）<DatePicker startNum={cfg.startNum} label="開始日" value={cfg.startNum} holidays={cfg.hol} min={3} sundayOnly onChange={day=>changePeriod('startNum',day)}/></label>
    <label>終了日<DatePicker startNum={cfg.startNum} label="終了日" value={cfg.endNum} holidays={cfg.hol} min={cfg.startNum+13} max={cfg.startNum+27} onChange={day=>changePeriod('endNum',day)}/></label>
    <label>作成日<DatePicker startNum={cfg.startNum} label="作成日" value={cfg.createNum} holidays={cfg.hol} onChange={day=>field('createNum',day)}/></label>
    <label>計画年休の標準回数<input type="number" min={0} max={4} value={cfg.nLeave} onChange={e=>field('nLeave',+e.target.value)}/>
    <small>「職員別設定」での指定を優先。標準を選んだ職員に適用</small></label>
    <label>探索時間上限（秒）<input key={active.id+':'+searchLimitSeconds(cfg)} type="number" inputMode="numeric" min={1} max={300} step={1} defaultValue={searchLimitSeconds(cfg)} onBlur={e=>{
  const input=e.currentTarget;
  const next=searchLimitSeconds({searchLimitSeconds:input.valueAsNumber});
  input.value=String(next);
  if(next!==searchLimitSeconds(cfg))field('searchLimitSeconds',next);
 }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
    <label>補助を寄せたい曜日<select value={cfg.prefDow} onChange={e=>field('prefDow',+e.target.value)}>{['指定なし','月','火','水','木','金'].map((v,i)=>
    <option value={i} key={i}>{v}</option>)}</select></label>
    <fieldset className="rest-interval">
  <legend>単休（飛び石）：休日の間に空ける日数</legend>
  <div className="rest-interval-row">
   <label>最小<input aria-label="休日の間に空ける最小日数" type="number" min={1} max={5} value={cfg.patMin} onChange={e=>field('patMin',+e.target.value)}/></label>
   <span aria-hidden="true">〜</span>
   <label>最大<input aria-label="休日の間に空ける最大日数" type="number" min={1} max={5} value={cfg.patMax} onChange={e=>field('patMax',+e.target.value)}/></label>
  </div>
 </fieldset>
 <section className="rest-count-settings" aria-labelledby="rest-count-heading">
  <h3 id="rest-count-heading">廃休買上回数</h3>
  <p className="fine muted">作成期間全体での1人あたりの上限です。空欄はおまかせ、0回は使用しません。区分未指定の職員には、従来の共通設定が適用されます。</p>
  {(['本務者','非常勤'] as const).map(staffKind=>{
   const targets=restTargetsFor(cfg,staffKind);
   return <fieldset className="rest-count-group" key={staffKind}>
    <legend>{staffKind}</legend>
    <div className="form-grid rest-count-fields">{(['廃休','買上'] as const).map(kind=>
    <label key={kind}>{kind}の上限
     <input aria-label={staffKind+'の'+kind+'の上限（1人あたり）'} type="number" min="0" max={restLimits[kind]} step="1" inputMode="numeric" placeholder="おまかせ"
      value={targets[kind]==null?'':Math.min(targets[kind],restLimits[kind])} disabled={inputsDisabled}
      onChange={e=>{
       const input=e.currentTarget;
       if(!input.validity.valid)return;
       const value=input.value===''?undefined:input.valueAsNumber;
       if(value!==undefined&&!Number.isSafeInteger(value))return;
       edit(next=>{
        const limits={...restTargetsFor(next,staffKind)};
        if(value===undefined)delete limits[kind];
        else limits[kind]=value;
        next.restTargetsByStaffKind={...next.restTargetsByStaffKind,[staffKind]:limits};
       });
      }}/>
    </label>)}</div>
   </fieldset>;
  })}
  {targetIssue(cfg)&&<p role="alert">{targetIssue(cfg)}</p>}
 </section>
 <div className="date-picker-pair">
    <DateListCalendar key={cfg.startNum} title="祝日" hint="勤務表で祝日として扱う日を選択します。" values={cfg.hol} startNum={cfg.startNum} onChange={v=>field('hol',v)}/>
    <SupportCalendar key={active.id} cfg={cfg} disabled={inputsDisabled} onEdit={edit}/></div></div>
    <div className="reduction-settings">
  <ReductionCalendar key={active.id} cfg={cfg} disabled={inputsDisabled} onEdit={edit}/>
  <div className="reduction-clear">
   {adjustmentClearControl('keqRaw','欠区',reductionCounts.clearable)}
   {reductionCounts.protected>0&&<p className="fine muted">勤務表を固定した日の設定 {reductionCounts.protected} 件は一括クリアの対象外です。</p>}
  </div>
 </div>
    <h3 className="subheading">優先度の強さ</h3>
    <div className="form-grid">{(['d','a','h'] as const).map((k,q)=>
    <label key={k}>{['入りたい担務','避けたい担務','補助'][q]}（1級 / 2級 / 3級）<div className="weight-row">{cfg.prioW[k].map((v,i)=>
    <input aria-label={`${['入りたい担務','避けたい担務','補助'][q]} ${i+1}級の強さ`} aria-describedby={`priority-${k}-range`} type="number" min={1} max={100} step={1} key={i} value={k==='h'?v/50:v} onChange={e=>edit(n=>{n.prioW[k][i]=+e.target.value*(k==='h'?50:1)})}/>)}</div>
    <small id={`priority-${k}-range`} className="priority-range">1〜100の整数。100は{k==='a'?'可能な限り避ける':k==='h'?'可能な限り配置（マイナスは回避）':'可能な限り配置'}。</small></label>)}</div></section>
 );
}
