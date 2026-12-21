import {specialPlan} from './special.mjs';
import {SUPPORT, OTHER_WORK, isAnnualLeave, readDays} from './input.mjs';
import {allowsPeriodRest, restKinds, restTargetsFor} from './rest-targets.mjs';
import {SEASONAL_LEAVE} from '../roster-rules.mjs';

// Each weekend duty consumes a weekday rest unless converted. Count holidays
// separately and deliberately overestimate supply when a transfer is uncertain.
export function weeklyCapacity(cfg){
 const days=readDays(cfg);
 cfg=specialPlan(cfg,days).base;
 const weeks=[];
 for(let start=0;start<days.length;start+=7){
  const week=days.slice(start,start+7);
  const required=week.reduce((sum,day)=>{
   const support=cfg.staff.filter((person,p)=>fixed(person,p,day)===SUPPORT).length;
   return sum+day.required.length+Math.max(day.support,support);
  },0);
  function fixed(person,p,day){
   return cfg.rosterLocks?.[day.date]?.find(cell=>cell.name===person.name)?.value||cfg.hope[p]?.[day.index];
  }
  let capacity=0;
  for(const [p,person] of cfg.staff.entries()){
   const limits=restTargetsFor(cfg,person.kind);
   let available=0,maximum=0,otherWork=0;
   for(const day of week){
    const value=fixed(person,p,day);
    if(OTHER_WORK.includes(value))otherWork++;
    const usable=value?value===SUPPORT||cfg.duty.includes(value):
     !day.off||day.support>0||day.required.some(i=>person.ok[i]);
    if(usable)available++;
    if(day.holiday){
     // A fixed rest on a holiday can also absorb a weekend transfer.
     if(usable||['週休','非番'].includes(value))maximum++;
    }else if(!day.off){
     if(!isAnnualLeave(value)&&!OTHER_WORK.includes(value)&&!SEASONAL_LEAVE.includes(value)&&value!=='特別休')maximum++;
    }else if(usable&&allowsPeriodRest(limits,day.weekday===0?'廃休':'買上'))maximum++;
   }
   capacity+=Math.max(0,Math.min(available,maximum,6-otherWork));
  }
  weeks.push({week:start/7+1,required,capacity,shortage:Math.max(0,required-capacity)});
 }
 return weeks;
}

// Broad relaxations are evidence only. They must never become applicable repairs.
export function* conditionTrials(cfg){
 for(const kind of restKinds){
  if(!cfg.staff.some(person=>restTargetsFor(cfg,person.kind)[kind]!=null))continue;
  const next=structuredClone(cfg);
  for(const limits of [next.restTargets,...Object.values(next.restTargetsByStaffKind??{})]){
   if(limits)delete limits[kind];
  }
  yield {label:kind+'の上限をおまかせにする',next};
 }
 if(Object.values(cfg.rosterLocks??{}).some(row=>row.length)){
  yield {label:'日・週の固定を外す',next:{...cfg,rosterLocks:undefined}};
 }
 if(cfg.staff.some(person=>person.leaveFixed)){
  yield {label:'年休の回数固定を外す',next:{...cfg,staff:cfg.staff.map(person=>({...person,leaveFixed:false}))}};
 }
 if(cfg.hope.some(row=>row.some(Boolean))){
  yield {label:'希望休・固定勤を外す',next:{...cfg,hope:cfg.hope.map(row=>row.map(()=>''))}};
 }
}
