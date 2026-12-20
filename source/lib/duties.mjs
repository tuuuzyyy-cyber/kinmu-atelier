import {splitDutyAreas as split,SEASONAL_LEAVE,FLEX_REST,FLEX_REST_LABEL} from '../public/roster-rules.mjs';

const reserved=[FLEX_REST,...SEASONAL_LEAVE,FLEX_REST_LABEL,'年休','計年','特別休','非番','週休','祝日休','補助','研修','出張'];
export function dutyReferences(cfg,index){
 const name=cfg.duty[index];
 const clear=!!name&&!reserved.includes(name)&&!cfg.duty.some((d,i)=>i!==index&&d===name);
 return {name,hope:clear?cfg.hope.reduce((n,row)=>n+row.filter(v=>v===name).length,0):0,
  reductions:clear?cfg.keqRaw.filter(r=>split(r.areas).includes(name)).length:0,clear};
}
export function dutyLockDates(cfg,index){
 const refs=dutyReferences(cfg,index);
 if(!refs.clear)return [];
 return Object.entries(cfg.rosterLocks||{}).filter(([,entries])=>entries.some(entry=>entry.value===refs.name))
  .map(([day])=>Number(day)).sort((a,b)=>a-b);
}
export function removeDuty(cfg,index){
 if(!Number.isInteger(index)||index<0||index>=cfg.duty.length)throw Error('削除する担務を選択してください。');
 if(cfg.duty.length<=1)throw Error('担務は1種類以上残してください。');
 if(dutyLockDates(cfg,index).length)throw Error('対象の勤務表の固定を解除してから、担務を削除してください。');
 const refs=dutyReferences(cfg,index),next=JSON.parse(JSON.stringify(cfg));
 next.duty.splice(index,1);
 if(next.extraRaw)next.extraRaw=next.extraRaw.filter(row=>row.mode!=='vacancy'||row.dutyIndex!==index);
 for(const row of next.extraRaw||[]){
  if(row.dutyIndex===index)delete row.dutyIndex;
  else if(row.dutyIndex>index)row.dutyIndex--;
 }
 if(next.nextDayRules){
  const shifted = duty => duty > index ? duty-1 : duty;
  next.nextDayRules=next.nextDayRules.filter(rule=>rule.after!==index).map(rule=>({
   after:shifted(rule.after),next:rule.next.filter(duty=>duty!==index).map(shifted)
  }));
 }
 for(const key of ['wd','sat','sun','holDuty'])next[key].splice(index,1);
 for(const flags of Object.values(next.weekdayDuties || {})) flags.splice(index,1);
 next.staff.forEach(p=>{p.ok.splice(index,1);p.pri.splice(index,1);});
 next.priority=next.staff.map(p=>p.pri.slice());
 if(refs.clear){
  next.hope=next.hope.map(row=>row.map(v=>v===refs.name?'':v));
  next.keqRaw=next.keqRaw.flatMap(r=>{
   const names=split(r.areas);if(!names.includes(refs.name))return [r];
   const remaining=names.filter(d=>d!==refs.name);return remaining.length?[{...r,areas:remaining.join('、')}]:[];
  });
 }
 return next;
}
