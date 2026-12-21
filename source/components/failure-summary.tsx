import RepairDiagnosis,{type VerifiedRepair} from './repair-diagnosis';
import {AlertCircle} from 'lucide-react';
import {dateFromDay} from '../lib/roster-dates';
import {SEASONAL_LEAVE,FLEX_REST,flexibleRestDisplay} from '../public/roster-rules.mjs';
import {type FailureDiagnostic} from './failure-table';
import {type Config} from './staffing-input-rules';
import type {FailureKind} from '../lib/roster-types';
import {diagnoseRepairableInputs,repairDateLabel} from '../lib/roster-repair.mjs';

export default function FailureSummary({cfg,diagnostic,reason,failureKind,retrySeconds,onRetry,onTrial,onOpen,onDismiss,onApply}:{
 retrySeconds:number; onRetry?:()=>void; onApply:(repair:VerifiedRepair)=>void; cfg:Config; diagnostic?:FailureDiagnostic|null; reason:string; failureKind?:FailureKind; onOpen?:(target:{day:number;person:number})=>void; onTrial?:(target:{day:number;person:number})=>void; onDismiss?:()=>void;
}){
 const shortages=diagnostic?.rows.flatMap(row=>row.cells.flatMap((cell,index)=>
  cell.assigned<cell.required?[{...cell,num:row.num,duty:diagnostic.duties[index]}]:[]))??[];
 const first=shortages.find(cell=>cell.candidates===0)??shortages[0];
 const extra=diagnostic?.extra.find(row=>row.assigned<row.required);
 const date=(num:number)=>{const day=dateFromDay(num);return `${day.getUTCMonth()+1}/${day.getUTCDate()}`;};
 const lines=reason.split('\n').map(line=>line.trim().replace(/^\[停止原因\]\s*/, '')).filter(Boolean);
 const detail=lines.find(line=>/^(?:\[[^\]]+\]\s*)?\d+\/\d+/.test(line))??lines[0];
 const heading=failureKind==='conflict'?'現在の条件では成立しません':
  failureKind==='inputError'?'入力内容にエラーがあります':
  failureKind==='validationError'?'生成結果が独立検証に合格しませんでした':
  failureKind==='runtimeError'?'計算環境のエラーが発生しました':
  failureKind==='searchLimit'?'探索時間切れ・成立可否は未確定':
  failureKind==='searchExhausted'?'探索範囲内で成立案が見つかりませんでした':'勤務表が未成立です';
 const searchStopped=failureKind==='searchLimit'||failureKind==='searchExhausted';
 const findings=failureKind==='searchLimit'||failureKind==='runtimeError'||failureKind==='validationError'?[]:diagnoseRepairableInputs(cfg);
 const index=first?cfg.duty.indexOf(first.duty):-1;
 const eligible=index<0?[]:cfg.staff.flatMap((staff,p)=>staff.ok[index]?[{staff,p}]:[]);
 const only=eligible.length===1?eligible[0]:undefined;
 const requested=first&&only?(cfg.rosterLocks?.[first.num]?.find(entry=>entry.name===only.staff.name)?.value
  ??cfg.hope[only.p]?.[first.num-cfg.startNum]):undefined;
 const blockedByRequest=requested&&(
  [FLEX_REST,...SEASONAL_LEAVE,'特別休','年休','計年','非番','週休','祝日休','補助','研修','出張'].includes(requested)
  || (cfg.duty.includes(requested)&&requested!==first?.duty)
 );
 return <section className="generation-failure" role="status">
  <AlertCircle size={21} aria-hidden="true"/>
  <div>
   <h2>{heading}</h2>
   {findings.length>0&&<ul className="repair-findings" aria-label="確認できた不成立箇所">
    {findings.map(({day,message,targets},i)=><li key={day+':'+i}>
     <strong>{repairDateLabel(day)}</strong>
     <p>{flexibleRestDisplay(message)}</p>
     {onTrial&&targets.map(t=><button key={t.day+':'+t.person} onClick={()=>onTrial(t)}>{repairDateLabel(t.day)} {cfg.staff[t.person].name}さんを自動配置にして試す（未検証）</button>)}
     {onOpen&&targets.length>0&&<div className="repair-actions">{targets.map(target=>
      <button key={target.day+':'+target.person} type="button" className="button secondary" onClick={()=>onOpen(target)}>
       {repairDateLabel(target.day)} {cfg.staff[target.person].name}さんの指定を開く
      </button>)}</div>}
    </li>)}
   </ul>}
   {first?<p className="generation-failure-lead"><strong>{date(first.num)} · {first.duty}</strong>
    <span>必要{first.required}人 · {diagnostic?.actual?(searchStopped?'仮配置':'配置'):'配置可能'}{first.assigned}人 · 候補{first.candidates}人</span>
   </p>:extra?<p className="generation-failure-lead"><strong>{date(extra.num)} · 増員</strong><span>必要{extra.required}人 · 確保{extra.assigned}人</span></p>:null}
   {findings.length===0&&(first?.candidates===0&&only&&blockedByRequest?<p>唯一の担当可能者は{only.staff.name}さんです。この日の指定は「{flexibleRestDisplay(requested)}」です。</p>
    :detail?<p>{flexibleRestDisplay(detail)}</p>:<p>確認用勤務表の下にある停止原因を確認してください。</p>)}
   {searchStopped&&<p>{shortages.length>0?'表示している不足は確認用の配置例です。':'設定された時間・探索範囲内での結果です。'}別の組み合わせで成立する余地があります。</p>}
   {failureKind==='searchLimit'&&onRetry&&<button type="button" className="button secondary retry-search" onClick={onRetry}>
    同じ条件で再探索（今回のみ最大{retrySeconds}秒）
   </button>}
   {onTrial&&failureKind!=='runtimeError'&&failureKind!=='validationError'&&<RepairDiagnosis onApply={onApply} key={JSON.stringify(cfg)} cfg={cfg} preferred={findings.flatMap(f=>f.targets)}/>}
   {shortages.length>1&&<p>ほかに{shortages.length-1}件の担務不足があります。</p>}
   {lines.length>0&&(lines.length>1||!!(first?.candidates===0&&only&&blockedByRequest))&&<details><summary>停止理由の詳細</summary><p>{flexibleRestDisplay(reason)}</p></details>}
  </div>
  {onDismiss&&<button type="button" aria-label="閉じる" onClick={onDismiss}>×</button>}
 </section>;
}
