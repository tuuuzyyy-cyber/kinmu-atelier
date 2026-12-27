'use client';
import {nextDayRulesFor} from '../public/roster-rules.mjs';
import {dutyLabel} from '../lib/settings-types';
import {Plus} from 'lucide-react';
import type {SettingsProps,DeleteSetting} from '../lib/settings-types';
type Props=SettingsProps & {nextDayRules:ReturnType<typeof nextDayRulesFor>;nextRuleDuty:number;requestDeletion:DeleteSetting};
export default function NextDaySettings({cfg,edit,inputsDisabled,nextDayRules,nextRuleDuty,requestDeletion}:Props){
 return (
 <section className="settings-card" data-guide-settings>
  <div className="section-title">
   <details className="section-help">
    <summary>
    <h2>翌日の配慮</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary>
    <p>元の担務ごとに、翌日の候補となる担務を選びます。休みは配置条件に応じて自動で候補になります。「職員別設定」で「適用」にした職員が対象です。</p>
   </details>
   <button type="button" className="button secondary" data-next-guide="配慮を追加" disabled={inputsDisabled||nextRuleDuty<0}
    onClick={()=>edit(n=>{n.nextDayRules=[...nextDayRulesFor(n.duty,n.nextDayRules),{after:nextRuleDuty,next:[]}]})}><Plus size={16}/>配慮を追加</button>
  </div>
  {!nextDayRules.length&&<p className="empty-text">翌日の配慮は未設定です。</p>}
  <div className="next-day-rules">{nextDayRules.map((rule,i)=>
    <div className="next-day-rule" key={i}>
   <div className="next-day-header">
    <label data-next-guide="元の担務">元の担務<select value={rule.after} disabled={inputsDisabled} onChange={e=>{
     const after=Number(e.target.value);
     edit(n=>{n.nextDayRules=nextDayRulesFor(n.duty,n.nextDayRules).map((r,index)=>index===i?{...r,after}:r)});
    }}>{cfg.duty.map((name,index)=>
    <option key={index} value={index} disabled={index!==rule.after&&nextDayRules.some(other=>other.after===index)}>{dutyLabel(name,index)}</option>)}</select></label>
    <button type="button" className="duty-delete" disabled={inputsDisabled} aria-label={`${dutyLabel(cfg.duty[rule.after],rule.after)}の翌日の配慮を削除`} onClick={e=>requestDeletion('nextDayRules',i,e.currentTarget)}>削除</button>
   </div>
   <fieldset data-next-guide="翌日の担務" disabled={inputsDisabled}>
    <legend>翌日の担務</legend>
    <div className="next-day-choices">{cfg.duty.map((name,index)=>
    <label key={index}>
     <input type="checkbox" checked={rule.next.includes(index)} onChange={e=>{
      const checked=e.target.checked;
      edit(n=>{n.nextDayRules=nextDayRulesFor(n.duty,n.nextDayRules).map((r,k)=>k===i
       ?{...r,next:checked?[...r.next,index]:r.next.filter(d=>d!==index)}:r)});
     }}/>{dutyLabel(name,index)}
    </label>)}</div>
   </fieldset>
   {!rule.next.length&&<p className="fine muted">この設定は翌日の休みを優先します。</p>}
  </div>)}</div>
 </section>
 );
}
